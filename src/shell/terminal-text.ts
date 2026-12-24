/** 终端缓冲导出：把 xterm 的行（含折行、滚回历史与 gutter 列）还原成文本，供另存文件与复制使用。 */

export interface TerminalBufferLine {
  text: string;
  /** xterm 的 isWrapped：本行是上一逻辑行的软折行续行。 */
  wrapped: boolean;
  /** gutter 首次输出时刻（ms）；折行续行与空行为 null。 */
  time?: number | null;
  /** gutter 逻辑行号；空行为 null。 */
  line?: number | null;
}

export interface TerminalGutterOptions {
  showTimestamps?: boolean;
  showLineNumbers?: boolean;
}

export interface TerminalSelectionPoint {
  /** 0 起的缓冲列；结束坐标的 x 为不包含的右边界（xterm getSelectionPosition 的实际值）。 */
  x: number;
  /** 0 起的缓冲行（含滚回历史）。 */
  y: number;
}

function formatClock(epoch: number): string {
  const date = new Date(epoch);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 单行 gutter 前缀：`[HH:MM:SS] 行号 `；折行续行时间列留空对齐，空行返回空串。 */
export function formatGutterPrefix(
  time: number | null | undefined,
  line: number | null | undefined,
  options: TerminalGutterOptions,
): string {
  const showTime = Boolean(options.showTimestamps) && typeof time === 'number';
  const showLine = Boolean(options.showLineNumbers) && typeof line === 'number';
  if (!showTime && !showLine) return '';
  const timePart = options.showTimestamps ? (showTime ? `[${formatClock(time as number)}]` : ' '.repeat(10)) : '';
  const linePart = showLine ? String(line) : '';
  if (options.showTimestamps && options.showLineNumbers) return `${timePart} ${linePart} `;
  if (options.showTimestamps) return `${timePart} `;
  return `${linePart} `;
}

function gutterEnabled(options: TerminalGutterOptions | undefined): boolean {
  return Boolean(options?.showTimestamps || options?.showLineNumbers);
}

/**
 * 行数组转文本：没有 gutter 时把软折行拼回整行；有 gutter 时逐缓冲行输出前缀 + 正文，
 * 与屏幕逐行对应（折行续行只显示行号），去掉末尾空行。
 */
export function terminalBufferToText(
  lines: readonly TerminalBufferLine[],
  options?: TerminalGutterOptions,
): string {
  if (!gutterEnabled(options)) {
    const logical: string[] = [];
    for (const line of lines) {
      if (line.wrapped && logical.length > 0) {
        const last = logical.length - 1;
        logical[last] = (logical[last] ?? '') + line.text;
      } else logical.push(line.text);
    }
    while (logical.length > 0 && (logical[logical.length - 1] ?? '').trim() === '') logical.pop();
    return logical.length > 0 ? `${logical.join('\n')}\n` : '';
  }
  const out: string[] = [];
  for (const line of lines) {
    out.push(formatGutterPrefix(line.time, line.line, options as TerminalGutterOptions) + line.text);
  }
  while (out.length > 0 && (out[out.length - 1] ?? '').trim() === '') out.pop();
  return out.length > 0 ? `${out.join('\n')}\n` : '';
}

/** 选区转文本：按缓冲行切片并带上与屏幕一致的 gutter 前缀（调用方保证选区坐标来自同一缓冲）。 */
export function terminalSelectionToText(
  lines: readonly TerminalBufferLine[],
  start: TerminalSelectionPoint,
  end: TerminalSelectionPoint,
  options: TerminalGutterOptions,
): string {
  let first = { x: start.x, y: start.y };
  let last = { x: end.x, y: end.y };
  if (first.y > last.y || (first.y === last.y && first.x > last.x)) {
    first = { x: end.x, y: end.y };
    last = { x: start.x, y: start.y };
  }
  const useGutter = gutterEnabled(options);
  const out: string[] = [];
  for (let row = first.y; row <= last.y; row += 1) {
    const line = lines[row];
    const text = line?.text ?? '';
    const fromX = row === first.y ? Math.max(0, first.x) : 0;
    const toX = row === last.y ? Math.max(0, last.x) : undefined;
    const content = (toX === undefined ? text.slice(fromX) : text.slice(fromX, toX)).replace(/\s+$/, '');
    const prefix = useGutter && line ? formatGutterPrefix(line.time, line.line, options) : '';
    out.push(prefix + content);
  }
  return out.join('\n');
}

/** 默认文件名取标签标题 + 时间戳；替换 macOS / Windows 路径非法字符。 */
export function terminalSaveFileName(title: string, now: Date = new Date()): string {
  const safe = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${safe || 'terminal'}-${stamp}.txt`;
}
