import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import type { ProductErrorInfo, RightClickAction } from '../../shared/ipc.ts';
import {
  TERMINAL_FONT_STACKS,
  type TerminalCursorStyle,
  type TerminalFontFamily,
} from '../../shared/terminal-font.ts';
import { t } from '../../shared/i18n/index.ts';
import { attachSession } from '../session-stream.ts';
import { registerTerminal } from '../debug-bridge.ts';
import { GutterTracker } from '../gutter-tracker.ts';
import { resizeTerminal } from '../terminal-resize.ts';
import {
  terminalBufferToText,
  terminalSaveFileName,
  terminalSelectionToText,
  type TerminalBufferLine,
} from '../terminal-text.ts';

interface TerminalViewProps {
  sessionId: string;
  /** 标签 / 窗格标题：另存终端内容时作默认文件名。 */
  title: string;
  active: boolean;
  fontSize: number;
  fontFamily: TerminalFontFamily;
  lineHeight: number;
  cursorStyle: TerminalCursorStyle;
  cursorBlink: boolean;
  /** 只在新建终端时生效。 */
  scrollback: number;
  showLineNumbers: boolean;
  showTimestamps: boolean;
  theme: ITheme;
  rightClick: RightClickAction;
  rightClickCopySelection: boolean;
  /** 把复制 / 粘贴 / 全选 / 另存句柄交给外壳，供应用菜单调用；卸载时传 null。 */
  onReady?(handle: TerminalHandle | null): void;
  onError?(error: ProductErrorInfo): void;
}

interface GutterRow {
  /** 绝对行号，同时作为 React key。 */
  key: number;
  /** 该行首次输出的时刻；折行或空行为 null。 */
  time: number | null;
  /** 行号；空行不显示行号。 */
  line: number | null;
}

function formatClock(epoch: number): string {
  const date = new Date(epoch);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 单元格高度：用 xterm 可视区高度除以行数，随字号 / 行高自动变化。 */
function measureCellHeight(term: Terminal): number {
  const screen = term.element?.querySelector('.xterm-screen') as HTMLElement | null;
  if (!screen || term.rows <= 0) return 0;
  const height = screen.getBoundingClientRect().height / term.rows;
  return Number.isFinite(height) ? height : 0;
}

/** 应用菜单的编辑动作：终端是 canvas 渲染，只能通过实例方法操作选区。 */
export interface TerminalHandle {
  copy(): void;
  paste(): void;
  selectAll(): void;
  /** 把当前终端缓冲（含滚回历史）另存为文本文件。 */
  save(): void;
  /** 打开终端内搜索条并聚焦输入框。 */
  find(): void;
}

function pasteClipboard(term: Terminal | null): void {
  if (!term) return;
  void window.eterm.readClipboard().then((result) => {
    if (result.ok && result.value) term.paste(result.value);
  });
}

export function TerminalView({
  sessionId,
  title,
  active,
  fontSize,
  fontFamily,
  lineHeight,
  cursorStyle,
  cursorBlink,
  scrollback,
  showLineNumbers,
  showTimestamps,
  theme,
  rightClick,
  rightClickCopySelection,
  onReady,
  onError,
}: TerminalViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [gutterRows, setGutterRows] = useState<GutterRow[]>([]);
  const [cellHeight, setCellHeight] = useState(0);
  // 行号与时间基准按 xterm 缓冲行维护：折行与 scrollback 封顶都不会让两者错位。
  const trackerRef = useRef<GutterTracker | null>(null);
  const gutterFrameRef = useRef<number | null>(null);
  const rightClickRef = useRef(rightClick);
  const copySelectionRef = useRef(rightClickCopySelection);
  // 用 ref 保存回调：onReady / title / onError 变化不应该重建终端实例。
  const onReadyRef = useRef(onReady);
  const titleRef = useRef(title);
  const onErrorRef = useRef(onError);
  const gutterOptionsRef = useRef({ showTimestamps, showLineNumbers });

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    titleRef.current = title;
    onErrorRef.current = onError;
  }, [title, onError]);

  useEffect(() => {
    gutterOptionsRef.current = { showTimestamps, showLineNumbers };
  }, [showTimestamps, showLineNumbers]);

  useEffect(() => {
    rightClickRef.current = rightClick;
    copySelectionRef.current = rightClickCopySelection;
    if (rightClick !== 'menu') setMenu(null);
  }, [rightClick, rightClickCopySelection]);

  const getTracker = (): GutterTracker => (trackerRef.current ??= new GutterTracker());

  const collectBufferLines = (term: Terminal): TerminalBufferLine[] => {
    const buffer = term.buffer.active;
    const tracker = getTracker();
    const lines: TerminalBufferLine[] = [];
    for (let row = 0; row < buffer.length; row += 1) {
      const line = buffer.getLine(row);
      if (!line) continue;
      // 与 gutter 显示一致：只在可见列内有内容时算一行，折行续行不记时间。
      const hasContent = Boolean(line.translateToString(true, 0, term.cols));
      const lineNumber = tracker.lineOf(row);
      lines.push({
        text: line.translateToString(true),
        wrapped: line.isWrapped,
        time: !hasContent || line.isWrapped ? null : tracker.timeOf(row),
        line: hasContent ? lineNumber : null,
      });
    }
    return lines;
  };

  const copyCurrentSelection = (): void => {
    const term = termRef.current;
    if (!term || !term.hasSelection()) return;
    const options = gutterOptionsRef.current;
    const range = term.getSelectionPosition();
    const buffer = term.buffer.active;
    let text = term.getSelection();
    if (
      range &&
      buffer.type === 'normal' &&
      (options.showTimestamps || options.showLineNumbers)
    ) {
      text = terminalSelectionToText(collectBufferLines(term), range.start, range.end, options);
    }
    void window.eterm.writeClipboard(text);
    term.clearSelection();
  };

  const saveToFile = async (): Promise<void> => {
    const term = termRef.current;
    if (!term) return;
    const result = await window.eterm.saveTerminalText(
      terminalBufferToText(collectBufferLines(term), gutterOptionsRef.current),
      terminalSaveFileName(titleRef.current),
    );
    if (!result.ok) onErrorRef.current?.(result.error);
  };

  // 不用 FitAddon.fit()：它直接调 term.resize 会触发行重排，列宽变化时 zsh 重画提示符会错位。
  const fitTerminal = (): void => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    const dimensions = fit.proposeDimensions();
    if (!dimensions || !Number.isFinite(dimensions.cols) || !Number.isFinite(dimensions.rows)) return;
    resizeTerminal(term, dimensions.cols, dimensions.rows);
  };

  const syncGutter = (): void => {
    const term = termRef.current;
    if (!term) return;
    const buffer = term.buffer.active;
    // 全屏应用（vim / top）没有行号意义，直接清空。
    if (buffer.type === 'alternate') {
      setGutterRows((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const tracker = getTracker();
    const rows: GutterRow[] = [];
    for (let i = 0; i < term.rows; i += 1) {
      const row = buffer.viewportY + i;
      if (row >= buffer.length) break;
      const line = buffer.getLine(row);
      // 空行不显示行号与时间，只保留占位高度，保证与终端逐行对齐。
      // 列宽变化不再重排缓冲行，缩窄后行尾可能留着屏幕外的旧内容，只按可见列判断。
      const hasContent = Boolean(line?.translateToString(true, 0, term.cols));
      const lineNumber = tracker.lineOf(row);
      rows.push({
        key: lineNumber,
        time: !hasContent || line?.isWrapped ? null : tracker.timeOf(row),
        line: hasContent ? lineNumber : null,
      });
    }
    setGutterRows((prev) => {
      if (
        prev.length === rows.length &&
        prev.every(
          (item, index) =>
            item.key === rows[index]?.key &&
            item.time === rows[index]?.time &&
            item.line === rows[index]?.line,
        )
      ) {
        return prev;
      }
      return rows;
    });
  };

  const scheduleGutterSync = (): void => {
    if (gutterFrameRef.current !== null) return;
    gutterFrameRef.current = requestAnimationFrame(() => {
      gutterFrameRef.current = null;
      syncGutter();
    });
  };

  const recordRows = (data: string): void => {
    const term = termRef.current;
    if (!term) return;
    const buffer = term.buffer.active;
    // 全屏应用的行没有行号意义，也不参与时间记录。
    if (buffer.type === 'alternate') return;
    // 解析完成后光标所在的缓冲行：折行后的行也算进来，屏幕行与行号才能一一对应。
    const endRow = buffer.baseY + buffer.cursorY;
    const newlines = (data.match(/\n/g) ?? []).length;
    getTracker().record({
      endRow,
      bufferLength: buffer.length,
      newlines,
      atCapacity: buffer.baseY >= (term.options.scrollback ?? 10000),
    });
    scheduleGutterSync();
  };

  const clearTerminal = (): void => {
    termRef.current?.clear();
    scheduleGutterSync();
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    trackerRef.current = new GutterTracker();
    const term = new Terminal({
      fontFamily: TERMINAL_FONT_STACKS[fontFamily],
      fontSize,
      lineHeight,
      cursorStyle,
      cursorBlink,
      scrollback,
      allowProposedApi: true,
      theme,
    });
    termRef.current = term;

    const fit = new FitAddon();
    fitRef.current = fit;
    term.loadAddon(fit);

    const search = new SearchAddon();
    searchRef.current = search;
    term.loadAddon(search);

    // 不加载 WebglAddon：xterm 6.0 的 WebGL 渲染器在本机把字形画成半透明细线，
    // 笔画发灰发虚；canvas 渲染器同字号下笔画实心、边缘干净。

    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = '11';
    term.open(host);
    fitTerminal();
    setCellHeight(measureCellHeight(term));
    scheduleGutterSync();

    onReadyRef.current?.({
      copy: () => copyCurrentSelection(),
      paste: () => pasteClipboard(term),
      selectAll: () => term.selectAll(),
      save: () => {
        void saveToFile();
      },
      find: () => {
        setFindOpen(true);
        // 等浮层挂载后再聚焦，否则 ref 还没指向输入框。
        requestAnimationFrame(() => findInputRef.current?.focus());
      },
    });

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
      const action = rightClickRef.current;
      if (action === 'off') return;
      if (action === 'paste') {
        if (copySelectionRef.current && term.hasSelection()) copyCurrentSelection();
        else pasteClipboard(term);
        return;
      }
      setMenu({
        x: Math.min(event.clientX, Math.max(0, window.innerWidth - 160)),
        y: Math.min(event.clientY, Math.max(0, window.innerHeight - 200)),
      });
    };
    host.addEventListener('contextmenu', onContextMenu);

    // 菜单不再注册 ⌘C / ⌘V，键盘路径统一在这里处理：终端选区在 canvas 上，
    // 浏览器默认编辑命令拿不到。Ctrl+C 不拦，仍交给终端发 SIGINT。
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown' || !event.metaKey || event.altKey) return true;
      if (event.code === 'KeyC') {
        if (!term.hasSelection()) return true;
        copyCurrentSelection();
        return false;
      }
      if (event.code === 'KeyV') {
        pasteClipboard(term);
        return false;
      }
      if (event.code === 'KeyA') {
        term.selectAll();
        return false;
      }
      return true;
    });

    const detach = attachSession(sessionId, {
      onData: (data) => {
        // 解析完成后再记录并同步：解析前缓冲行数还没到位，折行与提示符行都会算错。
        term.write(data, () => recordRows(data));
      },
      onExit: (info) => {
        const line =
          info.reason === 'network'
            ? `\r\n\x1b[2m${t('terminal.disconnected')}\x1b[0m\r\n`
            : `\r\n\x1b[2m${t('terminal.exited', { code: info.code ?? t('terminal.unknownCode') })}\x1b[0m\r\n`;
        term.write(line, () => recordRows(line));
      },
    });
    const detachDebug = registerTerminal(sessionId, term);

    const inputSubscription = term.onData((data) => {
      void window.eterm.writeSession(sessionId, data);
    });

    const observer = new ResizeObserver(() => {
      if (!host.isConnected || host.clientWidth === 0 || host.clientHeight === 0) return;
      fitTerminal();
      setCellHeight(measureCellHeight(term));
      scheduleGutterSync();
      void window.eterm.resizeSession(sessionId, term.cols, term.rows);
    });
    observer.observe(host);

    // 以渲染帧为准同步 gutter：onScroll / 写入回调当时 viewportY 可能还没跟上屏幕，
    // 读到旧视口会把行号对到错误的缓冲区行（表现为偶发空白行）。
    const renderSubscription = term.onRender(() => scheduleGutterSync());

    return () => {
      onReadyRef.current?.(null);
      observer.disconnect();
      renderSubscription.dispose();
      inputSubscription.dispose();
      if (gutterFrameRef.current !== null) {
        cancelAnimationFrame(gutterFrameRef.current);
        gutterFrameRef.current = null;
      }
      host.removeEventListener('contextmenu', onContextMenu);
      detach();
      detachDebug();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchRef.current = null;
    };
  }, [sessionId]);

  useEffect(() => {
    if (!active) return;
    // display:none 期间 fit 量不到尺寸，切回来时补一次。
    const frame = requestAnimationFrame(() => {
      const term = termRef.current;
      const fit = fitRef.current;
      if (!term || !fit) return;
      fitTerminal();
      setCellHeight(measureCellHeight(term));
      scheduleGutterSync();
      void window.eterm.resizeSession(sessionId, term.cols, term.rows);
      term.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active, sessionId]);

  useEffect(() => {
    // 外观来自配置：改完立即作用到已开着的终端，再补一次尺寸同步。
    // scrollback 是构造期选项，不在 applyOptions 范围内，只有新终端会拿到新值。
    const term = termRef.current;
    if (!term) return;
    term.options.fontSize = fontSize;
    term.options.fontFamily = TERMINAL_FONT_STACKS[fontFamily];
    term.options.lineHeight = lineHeight;
    term.options.cursorStyle = cursorStyle;
    term.options.cursorBlink = cursorBlink;
    fitTerminal();
    void window.eterm.resizeSession(sessionId, term.cols, term.rows);
    // 行高变更后 xterm 在下一帧才重算 cell 尺寸，紧接的 fit 会拿到旧值；补一帧再算。
    const frame = requestAnimationFrame(() => {
      if (!termRef.current || !fitRef.current) return;
      fitTerminal();
      setCellHeight(measureCellHeight(termRef.current));
      scheduleGutterSync();
      void window.eterm.resizeSession(sessionId, termRef.current.cols, termRef.current.rows);
    });
    return () => cancelAnimationFrame(frame);
  }, [fontSize, fontFamily, lineHeight, cursorStyle, cursorBlink, sessionId]);

  useEffect(() => {
    // 主题切换不重建终端，直接换调色板。
    const term = termRef.current;
    if (!term) return;
    term.options.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent): void => {
      if ((event.target as HTMLElement).closest('.terminal-menu')) return;
      setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);

  const closeFind = (): void => {
    setFindOpen(false);
    setFindQuery('');
    searchRef.current?.clearDecorations();
    termRef.current?.focus();
  };

  return (
    <>
      <div className="terminal-shell">
        {showLineNumbers || showTimestamps ? (
          <div
            className="terminal-gutter"
            data-testid="terminal-gutter"
            style={{
              background: theme.background,
              color: theme.foreground ? `${theme.foreground}99` : undefined,
              fontFamily: TERMINAL_FONT_STACKS[fontFamily],
              fontSize,
            }}
          >
            {gutterRows.map((row) => (
              <div
                className="terminal-gutter__row"
                key={row.key}
                style={{ height: cellHeight > 0 ? cellHeight : undefined }}
              >
                {showTimestamps ? (
                  <span className="terminal-gutter__time">{row.time ? `[${formatClock(row.time)}]` : ''}</span>
                ) : null}
                {showLineNumbers && row.line !== null ? (
                  <span className="terminal-gutter__num">{row.line}</span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        <div className="terminal-host" data-session-id={sessionId} ref={hostRef} />
      </div>
      {findOpen ? (
        <div className="terminal-find" data-testid="terminal-find">
          <input
            ref={findInputRef}
            data-testid="terminal-find-input"
            value={findQuery}
            placeholder={t('terminal.findPlaceholder')}
            onChange={(event) => {
              setFindQuery(event.target.value);
              // 边输边高亮；空串会清掉之前的匹配高亮。
              searchRef.current?.findNext(event.target.value, { incremental: true });
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (event.shiftKey) searchRef.current?.findPrevious(findQuery);
                else searchRef.current?.findNext(findQuery);
                return;
              }
              if (event.key === 'Escape') {
                // 吃掉 Esc：不触发全局命令，也不传给终端。
                event.preventDefault();
                event.stopPropagation();
                closeFind();
              }
            }}
          />
          <button
            className="icon-button"
            type="button"
            title={t('terminal.findPrev')}
            aria-label={t('terminal.findPrev')}
            data-testid="terminal-find-prev"
            onClick={() => searchRef.current?.findPrevious(findQuery)}
          >
            <ChevronUp size={13} strokeWidth={1.5} />
          </button>
          <button
            className="icon-button"
            type="button"
            title={t('terminal.findNext')}
            aria-label={t('terminal.findNext')}
            data-testid="terminal-find-next"
            onClick={() => searchRef.current?.findNext(findQuery)}
          >
            <ChevronDown size={13} strokeWidth={1.5} />
          </button>
          <button
            className="icon-button"
            type="button"
            title={t('terminal.findClose')}
            aria-label={t('terminal.findClose')}
            data-testid="terminal-find-close"
            onClick={closeFind}
          >
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>
      ) : null}
      {menu
        ? createPortal(
            <div
              className="terminal-menu"
              role="menu"
              data-testid="terminal-menu"
              style={{ left: menu.x, top: menu.y }}
            >
              <button
                className="terminal-menu__item"
                type="button"
                role="menuitem"
                onClick={() => {
                  copyCurrentSelection();
                  setMenu(null);
                }}
              >
                {t('common.copy')}
              </button>
              <button
                className="terminal-menu__item"
                type="button"
                role="menuitem"
                onClick={() => {
                  pasteClipboard(termRef.current);
                  setMenu(null);
                }}
              >
                {t('common.paste')}
              </button>
              <button
                className="terminal-menu__item"
                type="button"
                role="menuitem"
                onClick={() => {
                  termRef.current?.selectAll();
                  setMenu(null);
                }}
              >
                {t('common.selectAll')}
              </button>
              <button
                className="terminal-menu__item"
                type="button"
                role="menuitem"
                data-testid="terminal-menu-save"
                onClick={() => {
                  void saveToFile();
                  setMenu(null);
                }}
              >
                {t('terminal.save')}
              </button>
              <button
                className="terminal-menu__item"
                type="button"
                role="menuitem"
                onClick={() => {
                  clearTerminal();
                  setMenu(null);
                }}
              >
                {t('terminal.clear')}
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
