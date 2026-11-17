const MAX_TIMES = 20_000;
const KEEP_TIMES = 10_000;

/** 一次解析完成后的缓冲状态，供 GutterTracker 定位新增行。 */
export interface GutterRecordInput {
  /** 解析后光标所在的缓冲行（baseY + cursorY）。 */
  endRow: number;
  /** 解析后的缓冲总行数。 */
  bufferLength: number;
  /** 本次数据里的换行数。 */
  newlines: number;
  /** scrollback 是否已满（这时新行会挤掉顶部行）。 */
  atCapacity: boolean;
  now?: number;
}

/**
 * 终端 gutter 的行号与时间基准。
 *
 * 行号不按数据流里的 `\n` 计数，而是用 xterm 的缓冲行：一行内容折行后会占多个缓冲行，
 * 只有缓冲行索引才与屏幕逐行一致。逻辑行号 = baseL + row；scrollback 封顶后顶部行被丢弃，
 * baseL 随之前移，行号继续递增，旧的缓冲行索引换算出同一个逻辑行号。
 */
export class GutterTracker {
  private baseL = 0;
  private lastRow = 0;
  private lastLen = 1;
  private readonly times = new Map<number, number>([[0, Date.now()]]);

  /** 一次 write 解析完成后调用。 */
  record({ endRow, bufferLength, newlines, atCapacity, now = Date.now() }: GutterRecordInput): void {
    if (bufferLength < this.lastLen) {
      // 缓冲区被清空（clear / ⌘K）：旧行作废，行号从旧末行的下一号继续。
      this.baseL += this.lastRow - endRow + 1;
      this.times.set(this.baseL + endRow, now);
    } else if (atCapacity && newlines > 0) {
      // scrollback 已满：新增行把顶部行挤出去，逻辑行号随之前移。
      const grown = Math.max(0, bufferLength - this.lastLen);
      this.baseL += Math.max(0, newlines - grown);
      const advanced = Math.max(endRow - this.lastRow, newlines);
      for (let row = Math.max(0, endRow - advanced + 1); row <= endRow; row += 1) {
        this.times.set(this.baseL + row, now);
      }
    } else {
      for (let row = this.lastRow + 1; row <= endRow; row += 1) {
        this.times.set(this.baseL + row, now);
      }
    }
    this.lastRow = endRow;
    this.lastLen = bufferLength;
    this.trim();
  }

  /** 缓冲行 row 对应的行号（1 起）。 */
  lineOf(row: number): number {
    return this.baseL + row + 1;
  }

  /** 缓冲行 row 的首次输出时刻；没记录过返回 null。 */
  timeOf(row: number): number | null {
    return this.times.get(this.baseL + row) ?? null;
  }

  /** 时间表只服务当前滚回范围，超出后从最早的行开始丢。 */
  private trim(): void {
    if (this.times.size <= MAX_TIMES) return;
    for (const key of this.times.keys()) {
      if (this.times.size <= KEEP_TIMES) break;
      this.times.delete(key);
    }
  }
}