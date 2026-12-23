---
name: "ETerm 设计 token 与控件五态"
description: "F-15 交付物：设计 token 清单、控件五态规则、密度覆盖与禁用做法"
---

# ETerm 设计 token 与控件五态

> token 定义在 `src/shell/styles/tokens.css`；结构样式在 `src/shell/styles/app.css`；视觉重构层在 `src/shell/styles/workbench.css`（只覆盖视觉，不改变布局骨架）。新控件只能引用 token，不新增颜色与字号。
>
> 视觉方向：macOS 原生应用语言。浅色为白色内容区 + 系统灰侧栏（`#ececee`）+ 系统蓝强调（`#007aff`），深色为系统深灰（`#1e1e1e` / `#252527` / `#2c2c2e`）+ 系统蓝（`#0a84ff`）；全站统一 SF 系统字体（`--font-ui`），数据与路径用 SF Mono + `tabular-nums`，不用衬线标题与装饰纹理。控件按原生比例：6–12px 圆角、细边线、轻阴影；弹出菜单与命令面板用系统蓝高亮选中项。系统资源面板保持朴素控件并紧凑排版：文件系统用量与进度条同行，不隐藏信息。

## token 清单

| 类别 | token | 值 |
| ---- | ----- | -- |
| 背景 | `--bg-canvas` / `--bg-panel` / `--bg-overlay` | 深 `#1e1e1e` / `#252527` / `#2c2c2e`；浅 `#ffffff` / `#ececee` / `#ffffff` |
| 文本 | `--text-primary` / `--text-secondary` / `--text-tertiary` / `--text-disabled` | 深 `#f5f5f7` / `#a1a1a6` / `#86868b` / `#48484a`；浅 `#1d1d1f` / `#5e5e63` / `#86868b` / `#aeaeb2` |
| 边框 | `--border-subtle` / `--border-strong` | 深 `#38383a` / `#48484a`；浅 `#dedee2` / `#c6c6cc` |
| 状态 | `--status-success` / `--status-warning` / `--status-danger` / `--status-info` | 深 `#30d158` / `#ff9f0a` / `#ff453a` / `#0a84ff`；浅 `#248a3d` / `#b25000` / `#d70015` / `#007aff` |
| 交互遮罩 | `--hover-subtle` / `--hover-overlay` / `--active-overlay` | 浅色主题黑 4% / 6% / 10%；深色主题白 6% / 9% / 14% |
| 弹层 | `--backdrop` / `--shadow-overlay` | 浅色 `rgba(0,0,0,0.28)` / 深色 `rgba(0,0,0,0.5)`；双层柔和投影 + 细边线 |
| 主按钮 | `--primary-bg` / `--primary-text` / `--primary-hover` / `--primary-active` | 浅色系统蓝 `#007aff` 底白字（hover `#1a8cff` / active `#0062cc`）；深色 `#0a84ff` 底白字（hover `#409cff` / active `#0071e3`） |
| 字号 | `--font-aux` / `--font-body` / `--font-section` / `--font-display` | 12 / 13 / 15 / 22 px |
| 字体 | `--font-ui` / `--font-mono` | SF 系统字体栈（-apple-system / SF Pro Text / PingFang SC） / SF Mono 等宽 |
| 间距 | `--space-tight` / `--space-base` / `--space-container` / `--space-block` / `--space-section` | 4 / 8 / 12 / 16 / 24 px |
| 圆角 | `--radius-sm` / `--radius-md` / `--radius-lg` | 6 / 8 / 12 px |
| 尺寸 | `--row-height` / `--control-height` / `--panel-header-height` | 28 / 28 / 32 px（紧凑模式 26 / 26 / 30） |

终端内部的颜色不引用 CSS 变量：xterm 只认具体值，主题常量在 `TerminalView.tsx` 里与 tokens 保持同值。

## 主题

- 两套主题：深色（`:root` 默认）与浅色（`:root[data-theme="light"]`）。属性挂在 `html` 上，切换只换变量，不重建面板。
- 内置三档：`system` / `dark` / `light`，分别对应 macOS 深 / 浅两套系统灰阶与系统蓝配色，存在 `config.json` 的 `ui.theme`；`system` 跟随 `prefers-color-scheme`，系统切换时实时响应。外部主题用 `ext:<id>` 存在同一字段。
- 首屏渲染前先按系统主题写好 `data-theme`，避免配置异步加载完成前闪一下深色；窗口 `backgroundColor` 也随系统深浅设置。
- 浅色覆盖范围：背景三层、文本四级、边框两级、状态四色、交互遮罩、弹层遮罩与阴影、主按钮四色。字号 / 间距 / 圆角 / 尺寸不动。
- xterm 用两套调色板（`TERMINAL_THEMES`），切换主题时写 `term.options.theme`，不重建终端实例。

### 外部主题

- 目录：`<用户数据目录>/themes/*.json`；设置「外观」里点「打开主题目录」会带过去，放好后点「刷新主题」。示例见 `examples/themes/nord.json`。
- 结构：`{ id, name, base, ui, terminal }`。
  - `id`：1–32 位小写字母 / 数字 / 短横线，不能是 `system` / `dark` / `light`。
  - `name`：1–40 字符，显示在下拉里。
  - `base`：`dark` / `light`，决定未覆盖 token 的兜底与 xterm 基础调色板。
  - `ui`：只允许颜色 token（`--bg-*` / `--text-*` / `--border-*` / `--status-*` / `--hover-*` / `--active-overlay` / `--backdrop` / `--primary-*`）。
  - `terminal`：只允许 xterm 颜色键（`background` / `foreground` / `cursor` / `selection*` / 16 色）。
- 校验：颜色只接受 `#rgb` / `#rrggbb` / `#rrggbbaa` / `rgb()` / `rgba()`；未知键、保留 id、非法 JSON、超过 64 KB 的文件整份跳过并记日志。文件按文件名排序，重复 id 保留第一份。
- 应用：`ui` 写成 `html` 的 inline CSS 变量，`terminal` 合并到内置调色板；切回内置主题会清空 inline 覆盖。主题只覆盖颜色，不覆盖字体 / 间距 / 圆角 / 尺寸。
- 缺失：选中的外部主题文件被删除或校验失败时回退系统主题，设置面板显示「外部主题（缺失）」与处理提示。

## 控件五态

| 控件 | 类名 | 默认 | hover | active | focus-visible | disabled |
| ---- | ---- | ---- | ----- | ------ | ------------- | -------- |
| 按钮 | `.button` | 浅底 + 细边框 + 轻阴影 | 主文字 9% 叠层 | 主文字 13% 叠层 | `--status-info` 描边 | 透明度 0.45 |
| 主按钮 | `.button--primary` | 系统蓝底白字 | `--primary-hover` | `--primary-active` | 同按钮 | 透明度 0.45 |
| 图标按钮 | `.icon-button` | 透明 | 白色 6% | 白色 10% | `--status-info` 描边 | 透明度 0.4、不可点 |
| 标签栏按钮 | `.tabbar__action` | 透明 | 白色 6% | 白色 10% | `--status-info` 描边 | 透明度 0.35 |
| 页签 | `.tab` | 透明 + 三级文字 | `--hover-subtle` + 二级文字 | `--text-secondary` 底 + `--bg-panel` 文字 | `--status-info` 描边 | — |
| 分段按钮 | `.monitor-sort button` | 透明 + 次级文字 | 主文字 | 选中项白底 + 轻阴影 | `--status-info` 描边 | — |
| 链接按钮 | `.link-button` | 系统蓝文字，无下划线 | 下划线 | — | `--status-info` 描边 | — |
| 输入 / 下拉 | `.form-row input` / `select` | 画布底 + 细边框 | 强边框 | — | `--status-info` 描边 | 透明度 0.5 |
| 复选框 | `.settings-check input` | 主题色 accent | — | — | `--status-info` 描边 | — |

- 过渡只给背景 120ms；不做位移与缩放动画。
- 页签选中态为白底 + 细边线 + 轻阴影（macOS 分段标签），未选中页签用次级文字，hover 才提亮。
- 分段按钮（如进程排序）当前项用白底 + 轻阴影突出，底轨是主文字 7% 叠层；命令面板与弹出菜单选中项用系统蓝底白字（原生菜单高亮）。
- 焦点一律用 `:focus-visible`，避免鼠标点击后留下描边。
- 分隔条是拖拽控件：`cursor` 按方向切换，命中区用伪元素撑到 7px，hover 时边框变强。

## 密度

`data-density="compact"` 只覆盖三个尺寸 token（行高、控件高、面板头高），不改颜色与字号。新增控件必须用这三个 token 定高，才能跟着密度一起变。

## 文案与 i18n

- 界面文案一律走 `t('key')`，禁止在组件里写中文字符串；字典在 `src/shared/i18n/zh-CN.ts` / `en-US.ts`，新增 key 必须两份同步（类型会强制）。
- key 用点分命名，按模块分组：`common.*` / `error.*` / `menu.*` / `tree.*` / `files.*` / `transfer.*` / `monitor.*` / `settings.*` / `connection.*` / `forward.*` / `tab.*`。
- 插值用 `{name}` 占位符，不拼字符串；数量类文案在字典里写全（如 `{count} 秒` / `{count}s`）。
- 不翻：源码注释、`docs/` 与 `_pm/` 文档、外挂组件自带的 label / options。
- 错误码只存 key，界面用 `ProductError.toInfo()` 按当前语言取文案；需要分支判断的差异用结构化字段（如 `reason`），不得匹配文案。

## 约束

- 禁止在组件里写十六进制颜色；例外只有 xterm 的两套调色板。
- 禁止新增字号；需要层级时用字重与颜色区分。
- 新增颜色必须同时给出深 / 浅两套值，并走 `data-theme` 覆盖。
- 控件五态缺一不可；新增控件先在 `app.css` 补齐五态再接到界面。
- 新增界面文案必须同时补两份字典，并跑一次 `npm run smoke` 的中英切换断言。
- 验证：`npm run smoke` 覆盖设置面板即时生效、主题切换（断言 `data-theme` 与背景色）、字号恢复与分隔条拖拽落盘；`npm run typecheck` 守住组件属性。
