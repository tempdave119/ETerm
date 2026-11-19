---
name: "对标产品源码安全审计 2026-11"
description: "四款竞品浅克隆后的源码级静态检查：凭据存储、遥测、沙箱配置、命令执行、网络监听面；结论是安装建议"
---

# 对标产品源码安全审计（可安装性评估）

审计时点：2026-11-19。方法：`git clone --depth 1` 浅克隆四个仓库（共 120 MB，位于 `tmp/security-audit/`，不入库），做定向静态检查——凭据存储、遥测上报、应用沙箱配置、命令执行面、自定协议与更新器、本机网络监听。

**这是「能不能装到自己机器上跑」的评估，不是完整代码审计。** 未运行程序、未做依赖漏洞扫描（SCA）、未做动态测试、未逐文件通读。

## 一、结论：安装建议

| 产品 | 定级 | 建议 | 一句话理由 |
| --- | --- | --- | --- |
| **SSHYard** | 低（结构上） | **可装，优先**。用在测试机或非关键环境 | 依赖面最小、密码学最现代、Agent 默认关闭；但 23 天，未知项最多 |
| **EdgeTerm** | 中低 | **可装**。不要在它里面存重要生产密码 | 代码最克制、无遥测、权限模型最严；但凭据密钥不存钥匙串，本机可推导 |
| **uniTerm** | 中 | **可装，但要关两个开关**：不开 Local Services、AI 用非 Bypass 档 | 凭据加密正规；风险集中在自维护 fork、AI 自主执行、局域网服务 |
| **Tabby** | 中高 | **不建议在有生产凭据的机器上装**；要装就单独用户 + 不存密码 | `nodeIntegration: true` + 默认 Sentry 上报 + entitlements 仍申请摄像头/麦克风 |

**统一原则：四家都不要存生产凭据。** 这不是对某一家不信任，是这四个项目里没有任何一家做过第三方安全审计。

## 二、EdgeTerm

### 已验证的安全设计

| 项 | 证据 | 评价 |
| --- | --- | --- |
| 无遥测 | 全仓库域名统计只有 github.com / npm registry / opencollective | 干净 |
| 凭据加密 | `src-tauri/src/store.rs`：ChaCha20-Poly1305 + HKDF-SHA256，随机 salt，每文件独立 | AEAD 用法正确 |
| 前端权限 | `src-tauri/capabilities/default.json`：只有 core / opener / dialog / updater / process，**无 fs、无 shell、无 http** | Tauri 2 权限模型生效，前端拿不到文件与命令 |
| 更新校验 | `tauri.conf.json`：minisign 公钥 + GitHub Releases 端点 | 更新通道不可被替换 |
| 依赖 | 纯 Rust SSH（russh），无 OpenSSL / libssh2 | 无 C 库内存安全面 |

### 需要知道的风险

**1. 凭据密钥不存钥匙串，由机器 ID + 用户名派生（最重要）**

`store.rs` 用 `HKDF-SHA256(salt, machine_id + USER)` 派生密钥，注释自己写得很明白：

> "Anything running as this user on this machine can derive the same key: this protects the file at rest, not against a compromised account."

macOS 用 `ioreg` 取 `IOPlatformUUID`，Linux 用 `/etc/machine-id`（**所有用户可读**）。含义：
- 防的是「`credentials.json` 被拷到另一台机器」——这也是便携包跨机失效的原因
- **不防**「同一台机器上以你身份运行的任何进程」——它可以直接解密
- 对比：ETerm 用 `safeStorage`（系统钥匙串），Tabby 用独立 master passphrase，SSHYard 用系统钥匙串。**这三家都比它强**

这是明确的设计取舍（为了避开未签名构建的钥匙串反复弹窗），不是疏漏。但对「我要存生产密码」这个用途，它是四家里最弱的。

**2. CSP 完全禁用**：`"csp": null`。Tauri 不注入任何内容安全策略。缓解因素是 capabilities 权限极窄，即使 XSS 也拿不到 fs/shell。

**3. 无 OS 代码签名**：`signingIdentity: "-"`（ad-hoc）。`signed for automatic updates` 指的是更新包 minisign 签名，不是公证。

**4. 老算法兼容**：README 明说支持 "older network gear that only speaks legacy algorithms"。是否对新设备也放宽，需要实测。

## 三、Tabby

### 四个确定的高风险点

**1. `nodeIntegration: true` + `contextIsolation: false`**

`app/lib/window.ts:66-69`：

```ts
nodeIntegration: true,
contextIsolation: false,
```

这是 Electron 最危险的组合：渲染进程直接持有完整 Node 权限。**任何渲染层的 XSS、任何恶意插件，等于完整系统权限。** 这解释了它为什么会在半年内连出 4 条 RCE（`tabby://run`、拖放 ×2、ZMODEM 自动确认）。

同一文件还挂了 `preload: sentry.js`，Sentry 通过 preload 注入到每个窗口。

**2. 默认开启 Sentry 上报，且用户无法关闭**

`app/lib/sentry.ts`：

```ts
const SENTRY_DSN = 'https://4717a0a7ee0b4429bd3a0f06c3d7eec3@sentry.io/181876'
if (!process.env.TABBY_DEV) {
    init({ dsn: SENTRY_DSN, release, integrations: (i) => i.filter(x => x.name !== 'Breadcrumbs') })
}
```

- **非 dev 环境无条件初始化**，正式版全部上报
- 只过滤了 Breadcrumbs（说明作者有意识压降上报量），但**没有 `beforeSend` 脱敏钩子，没有 `sendDefaultPii: false`**
- **设置界面没有任何 telemetry 开关**，全仓库只有 `TABBY_DEV` 环境变量能绕过
- README 完全没提这件事

上报的是错误事件（栈、版本、设备信息），不是终端内容。但终端工具的异常栈里出现路径、命令片段、主机名是常事。**「默认开 + 不可关 + 未声明」这三点叠加，是本次审计里最实质的「不告知数据外发」。**

**3. entitlements 仍在申请摄像头和麦克风**

`build/mac/entitlements.plist` 现状：

| Entitlement | 是否必要 |
| --- | --- |
| `com.apple.security.device.camera` | **终端不需要** |
| `com.apple.security.device.audio-input` | **终端不需要** |
| `com.apple.security.cs.allow-unsigned-executable-memory` | 可再评估 |
| `com.apple.security.cs.allow-jit` | Electron 需要 |
| `com.apple.security.automation.apple-events` | 用途不明 |

CVE-2024-55950 的原话就是「过度宽松的 entitlements，包括摄像头、麦克风、个人目录」。**修复去掉了危险的注入开关，但两年后摄像头与麦克风的声明还在。** macOS 仍需用户授权才能实际访问，但声明本身扩大了 TCC 的可行范围。

**4. `tabby://` 自定义协议仍注册**：`app/lib/index.ts:41` 调 `setAsDefaultProtocolClient('tabby')`。CVE-2026-45035 的载体就是这个协议，虽然 `run` 分支已修，但攻击面结构还在。

### 凭据存储：能看，但密码学落后

`tabby-core/src/services/vault.service.ts`：

- 有独立 master passphrase（比 EdgeTerm 强，用户没设口令就不存密钥）
- KDF：PBKDF2-SHA512，**100,000 次**——OWASP 当前建议 210,000 起，偏低
- 加密：**AES-256-CBC，无 MAC**——不是 AEAD，没有完整性校验。本地文件场景风险有限，但属于过时设计

### 相对好的部分

- 有公开披露与修复记录，9 条公告都写了修复版本，响应速度可查（这是其他三家没有的）
- `hardenedRuntime: true`
- 自动更新走 electron-updater，有平台签名校验机制
- 插件生态活跃——但插件**从设置页一键安装、无审核、无沙箱**，运行在 `nodeIntegration` 环境里，风险等级等同「装了一个 npm 包并给它 root」

## 四、uniTerm

### 已验证的安全设计

| 项 | 证据 | 评价 |
| --- | --- | --- |
| 凭据加密 | `backend/credentials/crypto.go`：AES-GCM（AEAD），`enc:v1:` 前缀，每字段独立随机 nonce | 正确 |
| 密钥来源 | `store.go`：keychain 模式（系统钥匙串存随机主密钥）或 master-password 模式（密码派生 + 缓存到钥匙串自动解锁） | 设计正规 |
| 无遥测 | 全仓库域名统计无上报端点 | 干净 |
| AI 端点校验 | 测试里有对 `opencode.ai` / OpenAI 兼容端点的 URL 白名单校验 | 加分 |
| 本地服务认证 | `localsrv/telnet.go`：密码**强制**（空密码直接报错，「shell grants full access to this machine」）；`ssh.go` 同样要求用户名密码 | 有意识 |

### 四个真实风险

**1. 5 处 `replace` 到作者个人 fork，含加密库**

`go.mod`：

| 上游 | 实际使用 |
| --- | --- |
| `golang.org/x/crypto` | `github.com/ys-ll/crypto v0.57.1-0.20260922...` |
| `wailsapp/wails/v3` | `github.com/ys-ll/wails/v3` |
| `refraction-networking/utls` | `github.com/ys-ll/utls` |
| `jlaffaye/ftp` / `simples3` / `mosh-go` | 各自 fork |

不是「一定有后门」，而是**上游安全补丁不会自动到达**：`golang.org/x/crypto` 出了 CVE，你必须等作者手工 rebase。所有 SSH/SFTP 加密的地基掌握在一个人手里。

**2. AI Agent 有 Bypass 档**

四档审批（Bypass / 仅危险 / 危险+写 / 全确认）里，Bypass 意味着模型可以不经确认执行任意命令。攻击链：恶意终端输出 → 模型上下文 → 直接执行。

**3. MCP server 让外部 agent 操作已保存连接**

`backend/mcp/server.go` 起 `net.Listen("tcp4", ...)`。README 强调「凭据不出应用」，但**这不等于「命令不执行」**——能连上这个监听的本地进程就获得了一条通往所有已保存主机的执行通道。授权模型（谁可连、是否确认）在源码里没有看到显式鉴权层。

**4. Local Services 会在局域网开无认证服务**

`backend/localsrv/` 提供 HTTP / TFTP / SSH / FTP / Telnet / NFS / S3 七种临时服务。监听地址是 `fmt.Sprintf(":%d", cfg.Port)`——**绑定所有网卡，不是 127.0.0.1**。

| 服务 | 认证 |
| --- | --- |
| Telnet | 强制密码 |
| SSH / SFTP | 强制用户名 + 密码 |
| FTP | 用户名 + 密码，**可开启 anonymous** |
| **TFTP** | **无**（协议本身无认证） |
| **NFS** | **无** |
| HTTP 文件服务 | 需确认（配置项里没有认证字段） |

这些是用户主动开启的功能，不是默认运行。但**一旦开启，同一 WiFi 下任何人都能读写你指定的目录**。在咖啡厅或公司网络里开这个功能，等于主动共享文件。

**5. 30+ 协议 = 30+ 个解析器**，单人维护，全部未审计。这是「宽度」的必然代价。

## 五、SSHYard

### 本次审计里结构最干净的一个

| 项 | 证据 |
| --- | --- |
| 依赖面 | `go.mod`：13 个直接依赖，**0 个 replace，0 cgo** |
| 无浏览器内核 | 无 webview / webkit / cef 依赖（匹配到的 "chrome" 是窗口尺寸变量名） |
| 凭据加密 | `internal/vault/vault.go`：Argon2id 派生 KEK + **XChaCha20-Poly1305**（`NewX`），参数可配且有 budget 上限防 DoS |
| 密钥存储 | 系统钥匙串 / libsecret 存主密钥，密文在 `secrets.enc` |
| shell 处理 | 依赖 `mvdan.cc/sh/v3` 做 AST 解析，不是 `sh -c` 字符串拼接 |
| 生产代码无 `sh -c` | 全仓库 `"-c"` 匹配几乎都在 `_test.go`；唯一生产命中是 `internal/ai/policy/rules.go`——**那是识别 `-c` 的防御代码** |
| Agent 默认关闭 | README 明写 "agent access is off by default" |
| 数据不出境 | ACP agent "their work stays on the remote host"——模型在远端跑 |

### 风险

**1. 23 天，没有任何安全响应记录。** 3 个未决 issue 不是质量证明，是用户基数小。出漏洞时多快修、修得彻不彻底，无法评估——这是它最大的不确定性，且无法通过读代码解决。

**2. 能力堆满且全未审计**：多跳跳板、L/R/D 转发、HTTP/SOCKS5 代理、Docker 面板、tmux 管理器、内置编辑器、sudo 文件访问、跨主机直传、AI 三档审批。每一项都是攻击面。

**3. Linux 凭据链路复杂**：README 用整节篇幅讲 libsecret / D-Bus / Secret Service 排障，说明踩过坑。**凭据子系统失败时是拒绝服务还是降级明文，需要实测确认**——这是本次审计没有结论的一项。

**4. AGPL-3.0**：第三方无法做商业加固与分发，长期审计动力弱。

## 六、共性问题（四家都有）

1. **没有一家有第三方安全审计**。四家的「安全」都是自述 + 代码可读性推断。
2. **没有一家做完整的发布签名**。EdgeTerm 是 ad-hoc，uniTerm 无证书，SSHYard 用开发者身份自签，Tabby 有签名但 entitlements 过度。差别只在严重程度上。
3. **AI 能力正在成为新的默认攻击面**，而四家里只有 SSHYard 把「默认关闭」写进了默认值。

## 七、安全试用清单（建议照做）

**先做（5 分钟）**

1. 不要在你日常用的、有生产凭据的机器上装。
2. 装之前先看 `~/Library/Application Support/<App>` 或 `~/.config/<app>`，确认没有残留。
3. 装完后立刻检查这些目录里是否出现明文密码（`grep -r "password" 目录 | head`）。

**分产品注意事项**

| 产品 | 必做 |
| --- | --- |
| Tabby | 装完检查是否能关 Sentry（结论：不能，只能设 `TABBY_DEV=1` 或用 hosts 屏蔽 `sentry.io`）；不装任何第三方插件；不存生产密码 |
| uniTerm | 不开 Local Services（或只在可信网络开，优先 TFTP/NFS 之外的服务）；AI 用「全确认」档；不接 MCP server 到不可信客户端 |
| EdgeTerm | 可以存测试环境密码，不存生产密码；不要用便携包携带凭据 |
| SSHYard | 相对可放心；但先在一台测试机上跑一周再看 |

**长期（如果你要长期用某一款）**

4. 用 macOS 的「隐私与安全」逐项检查它申请了什么（Tabby 会申请摄像头/麦克风）。
5. 用 `lsof -i -P | grep <app>` 看它有没有监听端口（uniTerm 的 MCP / Local Services 应当只在主动开启时出现）。
6. 关注 GitHub Security Advisories 页，而不是只看 Release notes。

## 八、审计边界

- **浅克隆（`--depth 1`）**：没有历史提交，无法审计「某段代码是什么时候引入的」「是否曾经有过后门」。
- **未运行**：所有结论来自静态阅读。运行时的行为（尤其更新器、AI 请求、凭据读写）未验证。
- **未做依赖扫描**：没有跑 `npm audit` / `govulncheck` / `cargo audit`。
- **未逐文件通读**：Tabby 69 MB、uniTerm 25 MB，只做了定向检索与关键文件精读。
- **结论的适用范围**：只回答「是否值得信任它处理你日常的 SSH 凭据」这一层。不适用于合规审计或采购决策。

## 九、一句话总结

**四家的代码里都没有找到后门或恶意行为；风险全部来自「设计取舍」与「工程成熟度」。** 最该记住的两件事：Tabby 会默认把你的崩溃信息发到 sentry.io 且关不掉；EdgeTerm 的凭据加密在同一台机器上等于不设防。
