import type { Terminal } from '@xterm/xterm';

/**
 * 调整终端尺寸，但列宽变化时不重排已有行。
 *
 * 为什么：zsh（ZLE）把折行的提示符写成数条独立行，收到 SIGWINCH 后按旧宽度算出的行数
 * 用相对光标移动重画。xterm 若先重排这些行，光标行号已经变了，重画会错位，留下重复提示符
 * 或整行空白；来回拖动还会越积越多。xterm 6 没有关闭重排的公开选项，内部只在
 * `windowsMode` 为真时跳过重排（见 xterm Buffer.resize），所以这里临时打开它。
 *
 * 行列分两步：先只改列（跳过重排），再改行；第二步列数未变，xterm 不会再次重排，
 * 高度变化仍走正常的 scrollback 逻辑。
 */
export function resizeTerminal(term: Terminal, cols: number, rows: number): void {
  if (cols === term.cols && rows === term.rows) return;
  if (cols !== term.cols) {
    const options = term.options as { windowsMode?: boolean };
    options.windowsMode = true;
    try {
      term.resize(cols, term.rows);
    } finally {
      options.windowsMode = false;
    }
  }
  if (rows !== term.rows) term.resize(cols, rows);
}
