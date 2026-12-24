/** 终端缓冲导出：把 xterm 的行（含折行与滚回历史）还原成文本，供另存文件使用。 */

export interface TerminalBufferLine {
  text: string;
  /** xterm 的 isWrapped：本行是上一逻辑行的软折行续行。 */
  wrapped: boolean;
}

/** 软折行拼回整行，保留内部空行，去掉末尾的空行与光标占位。 */
export function terminalBufferToText(lines: readonly TerminalBufferLine[]): string {
  const logical: string[] = [];
  for (const line of lines) {
    if (line.wrapped && logical.length > 0) {
      const last = logical.length - 1;
      logical[last] = (logical[last] ?? '') + line.text;
    }
    else logical.push(line.text);
  }
  while (logical.length > 0 && (logical[logical.length - 1] ?? '').trim() === '') logical.pop();
  return logical.length > 0 ? `${logical.join('\n')}\n` : '';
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
