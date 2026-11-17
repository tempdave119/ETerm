import type { EtermApi } from '../shared/ipc.ts';

interface TerminalDebugApi {
  list(): string[];
  read(sessionId: string): string;
  size(sessionId: string): { cols: number; rows: number } | null;
  /** 单元格的像素尺寸，用于验证字号 / 行高是否真的作用到了渲染器。 */
  metrics(sessionId: string): { cellWidth: number; cellHeight: number } | null;
  /** 当前实际生效的终端外观选项。 */
  options(sessionId: string): {
    fontSize: number | undefined;
    fontFamily: string | undefined;
    lineHeight: number | undefined;
    cursorStyle: string | undefined;
    cursorBlink: boolean | undefined;
    scrollback: number | undefined;
  } | null;
  /** 逐行 dump 缓冲区文本与折行标记，排行号 / 时间映射问题用。 */
  lines(sessionId: string): { text: string; wrapped: boolean }[];
  /** 视口与缓冲区的行坐标，用于校验 gutter 与屏幕是否逐行对齐。 */
  viewport(sessionId: string): {
    viewportY: number;
    baseY: number;
    cursorY: number;
    length: number;
    rows: number;
  } | null;
  type(sessionId: string, data: string): boolean;
}

declare global {
  interface Window {
    eterm: EtermApi;
    __etermDebug?: TerminalDebugApi;
  }
}

export {};
