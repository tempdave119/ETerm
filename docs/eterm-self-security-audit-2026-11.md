---
name: "ETerm 自身安全审计 2026-11"
description: "用同一套检查项审查 ETerm 源码：渲染层沙箱、IPC、凭据、插件隔离、出网、依赖；含五家横向对比"
---

# ETerm 自身安全审计

审计时点：2026-11-19。范围：工作区 `src/`（118 个 TS/TSX 文件）+ `package.json` 构建配置 + `npm audit --omit=dev`。**未做动态测试、未逐文件通读、未做渗透验证。**

## 一、结论

**ETerm 在「正面防线」上是五家里最好的，在「纵深防御的边角」上是五家里最差的之一。**

正面防线指：渲染层沙箱、IPC 入参校验、凭据存储、出网行为。这四项 ETerm 不输任何一家，甚至优于全部四家。

纵深边角指：Electron fuses、CSP、扩展隔离、代码签名。这四项 ETerm 全部缺失，其中 **fuses 是与 Tabby 同病的那一项**。

一句话：**ETerm 现在能挡住「外部输入打进来」，挡不住「本机上的东西往上爬」。**

## 二、五家横向对比

| 维度 | ETerm | EdgeTerm | Tabby | uniTerm | SSHYard |
| --- | --- | --- | --- | --- | --- |
| 渲染层沙箱 | ✅ 三开关全开 | ✅ 权限极窄 | ❌ 两个致命开关 | 🟡 绑定全暴露 | ✅ 无 WebView |
| CSP | ❌ 无 | ❌ `null` | 🟡 未验证 | 🟡 | — |
| Electron fuses | ❌ 未配置 | — | ❌ 出过 CVE | — | — |
| 凭据存储 | ✅ 钥匙串 fail-closed | ⚠️ 机器派生 | 🟡 CBC + 10 万次 | ✅ GCM + 钥匙串 | ✅ Argon2id + XChaCha |
| IPC 入参校验 | ✅ 系统性 | 🟡 靠权限模型 | ❌ | 🟡 | 🟡 |
| 遥测 | ✅ 零 | ✅ 零 | ❌ **默认开 + 不可关** | ✅ 零 | ✅ 零 |
| 依赖漏洞 | ✅ 0 条 | 未扫 | 未扫 | 未扫 | 未扫 |
| 扩展隔离 | 🟡 面板沙箱／后端无 | — | ❌ 无 | 🟡 | 🟡 |
| 代码签名 | ❌ | ❌ ad-hoc | ✅ | ❌ | 🟡 |

读法：ETerm 在左半边（防外部）领先，在右半边（防本机）落后。

## 三、已验证的防线

### 3.1 渲染层沙箱：三个开关全部正确

`src/host/main.ts:242-247`：

```ts
webPreferences: {
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
}
```

对照 Tabby 的 `nodeIntegration: true` + `contextIsolation: false`——同一技术栈，配置完全相反的方向。**`sandbox: true` 这一条是 Tabby 没有的**，它让渲染进程跑在 OS 级沙箱里。

导航与外链两处也正确（`main.ts:254-258`）：

```ts
window.webContents.setWindowOpenHandler(({ url }) => {
  if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url);
  return { action: 'deny' };
});
window.webContents.on('will-navigate', (event) => event.preventDefault());
```

外链只放行 http/https，页内导航一律阻断——这正是 CVE-2026-45037（Tabby linkifier）的正确修复模式，ETerm 一开始就这么写。

### 3.2 凭据：fail-closed，绝不落明文兜底

`src/host/secret-codec.ts` 全文只有 20 行，关键在开头：

```ts
/** 明文只在 safeStorage 调用边界出现；不可用时直接拒绝，绝不落明文兜底。 */
if (!(await safeStorage.isAsyncEncryptionAvailable())) {
  throw new Error('系统钥匙串不可用，无法保存凭据');
}
```

**这是本次五家审计里唯一一处「加密不可用时拒绝服务」的实现。** 多数产品的做法是 fallback 到明文或弱加密（Tabby 的 vault 在没设主密码时就是这种情况）。fail-closed 意味着：钥匙串坏了，你存不了密码——但也不会静默地把密码写进一个假加密的文件。

配套：`src/services/credentials/store.ts:39` 文件权限 `0o600`；明文只在 set/get 调用栈停留，不落日志。

> **2026-12-23 更新（F-90）**：ad-hoc 签名下 macOS 无法稳定记住 `safeStorage` 的钥匙串授权，每次启动 / 连接会重复弹系统授权框（用户实测一次连接弹两次）。已改为应用自管密钥：`credentials.key`（32 字节随机值，0600）+ AES-256-GCM（`gcm1:` 载荷）；旧 safeStorage 密文仅用于首次读取并透明迁移。安全模型从「系统钥匙串授权」降为「本机用户 0600 文件权限 + 应用层加密」，同一 macOS 用户下的其他进程理论上可读密钥与密文；这是为消除反复授权弹窗做的取舍，相关实现见 `src/host/local-key-codec.ts` 与 `tests/host/local-key-codec.test.ts`。

### 3.3 IPC：系统性入参校验

`src/host/ipc.ts` 每个通道都做类型 + 长度校验，且常量集中定义：

```ts
const SESSION_ID_MAX = 64;   const PROTOCOL_MAX = 32;
const CWD_MAX = 4096;        const DATA_MAX = 1_000_000;
const ENV_ENTRIES_MAX = 64;  const ENV_VALUE_MAX = 8192;
const TARGET_MAX = 8192;
```

并且有一条容易被忽略但很关键的处理（`ipc.ts:61-63`）：

```ts
// 渲染层传的 env 不可信，locale 变量由主进程按本机环境补齐。
options.env = sessionLocaleEnv();
```

**渲染层传什么 env 都被丢弃**——这挡住了一整类「通过 env 注入 PATH / LD_PRELOAD」的攻击。四家里没有看到同等处理。

### 3.4 出网：零端点

`src/` 全量检索 `https://`：**0 个硬编码端点**。没有遥测、没有更新检查、没有崩溃上报、没有云端同步。与 Tabby 默认 Sentry 上报形成最鲜明的对比。

`npm audit --omit=dev`：**0 漏洞**（0 low / 0 moderate / 0 high / 0 critical）。

### 3.5 插件面板：沙箱正确

`src/shell/components/PluginPanel.tsx:83`：

```tsx
sandbox="allow-scripts allow-downloads"
```

**故意不给 `allow-same-origin`**——这是关键。给了它，iframe 就能读宿主的 DOM 与 storage；不给，插件脚本拿不到宿主渲染上下文。代码注释也写明了这个意图。

配套的 `eterm-plugin://` 协议有路径穿越防护（`src/shared/plugins.ts:244-250`）：

```ts
const segments = relative.split('/');
if (segments.some((s) => s === '' || s === '.' || s === '..')) return null;
```

拒绝空段、`.`、`..`。`%2e%2e%2f` 解码后会被同一检查拦住。

### 3.6 四条 Tabby RCE 路径天然不存在

- 无 linkifier（全仓库无 `webLinksAddon` / `linkProvider`）
- 无自定义 URL scheme
- 无 ZMODEM
- 无 agent forwarding（只用本地 agent 做认证）

## 四、四个缺口

### 缺口 1：Electron fuses 未配置（最高优先，与 Tabby 同病）—— **0.9.11 已恢复（配合 ad-hoc 签名）**

> **经历**：0.9.9 首轮加 fuses 但保持 `identity: null`（不重签），导致 arm64 上 Electron 自带的 linker-signed 签名失效、启动即 `SIGKILL (Code Signature Invalid)`；0.9.10 紧急移除 fuses；0.9.11 改为 `identity: "-"`（ad-hoc）让 electron-builder 在 fuses 之后重签，产物 `flags=0x10002(adhoc,runtime)`、`codesign --verify` 通过。
>
> **代价**：electron-builder 自动补 `com.apple.security.cs.disable-library-validation`（无 Team ID 时加载 Electron Framework 的必需条件），库验证因此关闭；但 `allow-dyld-environment-variables` 未开，`DYLD_INSERT_LIBRARIES` 与 `DYLD_LIBRARY_PATH` 两条注入路径仍不通，风险低于 Tabby CVE-2024-55950（两条都开）。
>
> **凭据影响**：Keychain 条目名未变，但 ACL 记录的签名身份从「无」变为「ad-hoc」，首次读取可能弹一次授权。

`package.json` 的 `build` 段自 0.9.11 起有 `electronFuses`（四项），且 `mac.identity` 为 `"-"`。含义：

| 默认开启的 fuse | 后果 |
| --- | --- |
| `runAsNode` | 任何本地进程可执行 `ETerm.app/Contents/MacOS/ETerm --run-as-node <script.js>`，以 ETerm 的身份运行任意 JS |
| `nodeOptions` | `NODE_OPTIONS=--require /tmp/x.js` 可以注入代码到主进程 |
| `nodeCliInspect` | 可被 `--inspect` 挂调试器 |

这正是 Tabby CVE-2025-22136（TCC Bypass via Misconfigured Node Fuses）的同一类问题。**不同的是 ETerm 没有申请摄像头/麦克风权限**，所以被利用后的收益远低于 Tabby——这是运气，不是设计。

对自用工具的实际影响：需要「其他本地进程已能以你的身份执行」才可利用，那时攻击者已经拿到了你的权限。所以严重度不是「高危」，但**它是纯配置问题，成本 10 分钟，没有理由不做**。

### 缺口 2：无 CSP —— **已修复（F-79）**

`src/shell/index.html` 没有 CSP meta，`src/host/main.ts` 没有 `onHeadersReceived` 注入，构建脚本也没有。

缓解因素很强：`sandbox: true` + 无远程资源加载（`index.html` 零外链）+ `will-navigate` 全阻断 + 无内联脚本入口。所以实际 XSS 面接近于零。

但与 EdgeTerm 的 `"csp": null` 一样，这是纵深防御缺一层。**加 CSP 时要注意 xterm 用内联样式，`style-src` 必须留 `'unsafe-inline'`，否则主题会挂。**

### 缺口 3：外挂组件无任何隔离（最实质的敞口）

`src/host/components.ts:64-65`：

```ts
const requireComponent = createRequire(join(root, 'loader.cjs'));
const loaded = requireComponent(entryPath) as ...
```

**在主进程 Node 环境里直接 `require` 组件代码。** 组件能做的和你自己写的主进程代码完全一样：读钥匙串、读 `~/.ssh`、发网络请求、改任意文件。

这比 Tabby 的插件更危险——Tabby 插件至少跑在渲染进程里（虽然 `nodeIntegration: true` 让它同样等于全权限，但还有一层进程边界）。ETerm 的组件是**主进程内**。

已知约束（roadmap 有记录）：「组件是完整 Node 环境，无 OS 沙箱——安装即信任」。所以这是**已知并接受**的风险，不是疏漏。但既然这轮审计的目的就是回答「能不能信」，这条要明写：**装组件 = 给它全部权限，只装你自己写或完整读过的。**

### 缺口 4：插件后端同样无隔离

iframe 沙箱保护的是**插件 UI**；插件的 CJS 入口（`plugin-runtime.ts` 的 `activate(api)`）在**主进程**跑，可以 `require('fs')` 直接写 `config.json`，绕过所有 IPC 校验。

实测验证过的边界：插件面板的 `postMessage` 只能到达插件自己的 runtime（`plugins-ipc.ts:144` 的 `panelMessage` 按 pluginId 转发），**不能调用宿主的 `config:save`**。所以提权链不成立——但插件后端本来就不需要走 IPC，它能直接写文件。

结论：**插件沙箱是 UI 隔离，不是能力隔离。** 表述上不能夸大。

### 附：不是缺口的项

- **无签名**（`mac.identity: null`）：charter 明确「不做发布签名、公证、商业化」，是取舍不是疏漏。代价是首次运行系统警告 + 无法验证二进制来源。
- **本地启动命令走 `/bin/sh -lc`**（`src/shared/local-command.ts:18`）：用户自己在设置里配的命令，等价于 shell 配置。只有在攻击者已能写 `config.json` 时才成为利用点，那时它已经拿到你的权限了。
- **`?debug` 调试桥**（`src/shell/debug-bridge.ts:6`）：只在 URL 带 `?debug` 时安装，且打包后主进程加载的是 `file://` 固定路径，用户无法注入查询串。

## 五、修复清单

### P0（成本低，建议立刻做）

**1. 配 electronFuses**

在 `package.json` 的 `build` 段加：

```json
"electronFuses": {
  "runAsNode": false,
  "enableNodeOptionsEnvironmentVariable": false,
  "enableNodeCliInspectArguments": false,
  "onlyLoadAppFromAsar": true
}
```

`onlyLoadAppFromAsar` 与现有的 `asarUnpack`（node-pty / serialport）不冲突：unpack 的原生模块在 `app.asar.unpacked` 下，仍会被正常解析。

另有两项建议**分两步上**：`enableEmbeddedAsarIntegrityValidation` 与 `enableCookieEncryption`。前者需要 electron-builder 生成完整性信息，第一次开启要单独验证打包产物能否启动；后者对 ETerm 无用（没有 cookie）。**改完必须跑一次 `npm run dist` 并实测 dmg 启动**——这是这类改动唯一的验证方式，不能只看 typecheck 通过。

**2. 补 CSP**

在 `src/shell/index.html` 加 meta，或主进程 `onHeadersReceived` 注入。最小可用策略：

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data:;
font-src 'self';
connect-src 'self';
object-src 'none';
base-uri 'none';
frame-src eterm-plugin:;
```

`style-src` 的 `'unsafe-inline'` 是 xterm 的硬需求（内联样式算行列尺寸）。dev 模式 Vite 需要 `ws://localhost`，要按 `isPackaged` 分支。

**3. 组件安装：经核查不需要改代码**

原计划是「加二次确认」。实际读代码后：`components-ipc.ts` 的安装通道只接受**随包示例的 id**（`readString(rawId, '组件 id', 64)` 后在 `sampleDirs` 里查找），不能传任意路径或任意来源。所以「用户被诱导安装恶意组件」这条路径不存在。

真正敞口在加载侧——`components.ts` 启动时扫 `<userData>/components/*` 并 `require`，这是设计上的「安装即信任」。本轮只加了一条边界注释，说明那行 `require` 拥有完整 Node 权限、上面的目录内校验是唯一屏障，防止后来者把它改成接受外部路径。

### 实施与验证结果

| 改动 | 文件 | 验证 |
| --- | --- | --- |
| `electronFuses` 四项 | `package.json` | **0.9.11 已恢复**：与 `identity: "-"` 配套后，x64 / arm64 产物均 `flags=0x10002(adhoc,runtime)`、`Signature=adhoc`，arm64 `codesign --verify` 返回 `valid on disk`；x64 打包版实际启动并跑通复制探针 |
| 生产 CSP（build 阶段注入 meta） | `vite.config.ts` | `dist/renderer/index.html` 含 CSP meta；打包版 CDP 实测 CSP violations **0**，页面与 xterm 正常渲染 |
| CSP 下插件面板可加载 | — | 启用 s3-browser 后注入 `eterm-plugin://` iframe，**无 `Refused to frame` 报错**，`frame-src eterm-plugin:` 生效 |
| 组件边界注释 | `src/host/components.ts` | `npm run typecheck` + 354 项单测通过 |
| **dmg 内最终产物** | — | 挂载 `release/ETerm-0.9.8-x64.dmg` 后读 fuses：四项均按预期；从 `app.asar` 取出 `dist/renderer/index.html`：CSP 策略完整无截断 |
| **`onlyLoadAppFromAsar` 兼容性** | — | 打包版实测：`Resources/components` 列出 serial / telnet，`Resources/plugins` 列出 s3-browser（extraResources 可读）；安装示例组件与插件 → 重启 → 组件从 userData 成功 require、插件面板注册成功 |

回归：`npm run typecheck` 无错、`npm test` 354/354、`npm run smoke` 通过、`npm run dist` 产出 124 MB dmg。

验证脚本：`tmp/csp-check.mjs`（主界面 + xterm）、`tmp/csp-plugin-check.mjs`（插件 iframe）、`tmp/fuses-assets-check.mjs`（组件 / 插件安装与加载链路）、`tmp/asar-read.cjs`（dmg 内 asar 校验）。

### P1（可选，看是否长期维护）

4. 插件列表里展示 manifest 声明的能力（现在有 `permissions` 字段但只是展示）。
5. 三处 `shell.openPath` 加注释锁定「入参必须是 main 侧常量，不得参数化」——防止未来有人顺手接一个渲染层参数。
6. 考虑把组件加载挪到 `utilityProcess`（Electron 提供的独立进程），至少做到进程隔离。这是结构性改动，值得单独立项。

## 六、与四家的关系：ETerm 不必学什么

审计到这里有一个反向结论：**四家里有几项 ETerm 不该模仿。**

| 不该学 | 谁在做 | 为什么 |
| --- | --- | --- |
| 默认错误上报 | Tabby | 不可关 + 未声明，是信任赤字不是功能 |
| 关闭 nodeIntegration 隔离 | Tabby | 它为此付出了 4 条 RCE 的代价 |
| 自定义 URL scheme | Tabby | `tabby://run` 是 critical 级 RCE 的载体 |
| 渲染层直接持有 fs / shell 权限 | uniTerm（Wails 绑定） | ETerm 的 IPC 校验层替掉了这个需求 |
| 用自维护 fork 替换核心加密库 | uniTerm | 上游补丁无法自动到达 |
| 局域网服务默认绑 0.0.0.0 | uniTerm | 用户一开就全网可见 |

## 七、审计边界

- **只读静态分析**：未运行应用、未做动态测试、未做渗透验证。
- **未逐文件通读**：118 个文件里精读了 `main.ts` / `ipc.ts` / `credentials/` / `plugins-*` / `components.ts` / `local-command.ts` / `debug-bridge.ts`，其余按关键词定向检索。
- **未做 SCA 之外的历史扫描**：只跑了 `npm audit --omit=dev`，没有 `npm audit`（含 dev）的全量结果，也没有对 `node-pty` / `serialport` 原生模块做二进制层面的检查。
- **`tmp/security-audit/` 的四家仓库**是 `--depth 1` 浅克隆，本报告对它们的引用只覆盖当前快照。
