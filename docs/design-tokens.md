---
name: "ETerm 设计 token 与控件五态"
description: "F-15 交付物：设计 token 清单、控件五态规则、密度覆盖与禁用做法"
---

# ETerm 设计 token 与控件五态

> token 定义在 `src/shell/styles/tokens.css`；结构样式在 `src/shell/styles/app.css`；视觉重构层在 `src/shell/styles/workbench.css`（只覆盖视觉，不改变布局骨架）。新控件只能引用 token，不新增颜色与字号。
>
> 视觉方向「墨蓝图纸」：浅色为雾蓝灰画布 + 纸白面板 + 钴蓝强调（`--status-info`），深色为冷调墨蓝黑 + 冰蓝强调；空态与弹层标题用衬线字体（`--font-serif`），数据与路径用等宽字体 + `tabular-nums`；来源卡 / 空态用淡网格纹理，面板标题前一枚 3px 竖标作为统一记号。

## token 清单

| 类别 | token | 值 |
| ---- | ----- | -- |
| 背景 | `--bg-canvas` / `--bg-panel` / `--bg-overlay` | 深 `#0b1118` / `#101923` / `#152231`；浅 `#eef2f6` / `#f9fbfd` / `#ffffff` |
| 文本 | `--text-primary` / `--text-secondary` / `--text-tertiary` / `--text-disabled` | 深 `#e8f0f8` / `#9db0c3` / `#6d8296` / `#45586b`；浅 `#101d2c` / `#42566a` / `#75879a` / `#a9b7c5` |
| 边框 | `--border-subtle` / `--border-strong` | 深 `#1c2b3a` / `#2d445b`；浅 `#dce4ed` / `#b8c6d5` |
| 状态 | `--status-success` / `--status-warning` / `--status-danger` / `--status-info` | 深 `#58c9a0` / `#e6b45f` / `#ff7d91` / `#6fa8ff`；浅 `#0c7a5e` / `#a66a08` / `#bf3548` / `#1b5fd1` |
| 交互遮罩 | `--hover-subtle` / `--hover-overlay` / `--active-overlay` | 浅色主题深蓝 4% / 6.5% / 11%；深色主题浅蓝 5% / 9% / 16% |
| 弹层 | `--backdrop` / `--shadow-overlay` | 浅色 `rgba(10,22,38,0.3)` / 深色 `rgba(3,7,13,0.62)`；阴影改为双层大留白投影 |
| 主按钮 | `--primary-bg` / `--primary-text` / `--primary-hover` / `--primary-active` | 浅色深海军蓝底白字；深色冰白底深字 |
| 字号 | `--font-aux` / `--font-body` / `--font-section` / `--font-display` | 12 / 13 / 16 / 28 px |
| 字体 | `--font-ui` / `--font-mono` / `--font-serif` | 系统无衬线 / SF Mono 等宽 / New York + 宋体（仅空态与弹层标题） |
| 间距 | `--space-tight` / `--space-base` / `--space-container` / `--space-block` / `--space-section` | 4 / 8 / 12 / 16 / 24 px |
| 圆角 | `--radius-sm` / `--radius-md` / `--radius-lg` | 5 / 7 / 10 px |
| 尺寸 | `--row-height` / `--control-height` / `--panel-header-height` | 30 / 30 / 34 px（紧凑模式 26 / 26 / 30） |

终端内部的颜色不引用 CSS 变量：xterm 只认具体值，主题常量在 `TerminalView.tsx` 里与 tokens 保持同值。

## 主题

- 两套主题：深色（`:root` 默认）与浅色（`:root[data-theme="light"]`）。属性挂在 `html` 上，切换只换变量，不重建面板。
- 内置三档：`system` / `dark` / `light`，新配色分别对应「墨蓝图纸」深 / 浅两套，存在 `config.json` 的 `ui.theme`；`system` 跟随 `prefers-color-scheme`，系统切换时实时响应。外部主题用 `ext:<id>` 存在同一字段。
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
| 按钮 | `.button` | 面板底 + 强边框 | `--bg-overlay` | `--bg-canvas` | `--status-info` 描边 | 透明度 0.5 |
| 主按钮 | `.button--primary` | 浅底深字 | 更浅 | 更深 | 同按钮 | 透明度 0.5 |
| 图标按钮 | `.icon-button` | 透明 | 白色 6% | 白色 10% | `--status-info` 描边 | 透明度 0.4、不可点 |
| 标签栏按钮 | `.tabbar__action` | 透明 | 白色 6% | 白色 10% | `--status-info` 描边 | 透明度 0.35 |
| 页签 | `.tab` | 透明 + 三级文字 | `--hover-subtle` + 二级文字 | `--text-secondary` 底 + `--bg-panel` 文字 | `--status-info` 描边 | — |
| 分段按钮 | `.monitor-sort button` | 透明 + 三级文字 | `--bg-overlay` + 主文字 | `--text-primary` 底 + `--bg-panel` 文字 | `--status-info` 描边 | — |
| 链接按钮 | `.link-button` | 次级文字 + 下划线 | 主文字 | — | `--status-info` 描边 | — |
| 输入 / 下拉 | `.form-row input` / `select` | 画布底 + 细边框 | 强边框 | — | `--status-info` 描边 | 透明度 0.5 |
| 复选框 | `.settings-check input` | 主题色 accent | — | — | `--status-info` 描边 | — |

- 过渡只给背景 120ms；不做位移与缩放动画。
- 页签选中态为纸白面板 + 顶部 2px 钴蓝描边；未选中页签降到次级文字，hover 才提亮。
- 分段按钮（如进程排序）当前项用钴蓝填充，文字取反色，确保「可切换」与「当前项」一眼识别。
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
