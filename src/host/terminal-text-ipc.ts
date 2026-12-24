import { dialog, ipcMain, type BrowserWindow } from 'electron';
import { writeFile } from 'node:fs/promises';
import { normalizeError } from '../core/errors.ts';
import { TERMINAL_IPC, type IpcResult } from '../shared/ipc.ts';
import { t } from '../shared/i18n/index.ts';
import { readString } from './validate.ts';

const CONTENT_MAX = 20_000_000;

function success<T>(value: T): IpcResult<T> {
  return { ok: true, value };
}

function failure(error: unknown): IpcResult<never> {
  return { ok: false, error: normalizeError(error).toInfo() };
}

/** 终端内容另存为：原生保存框选路径，主进程写 UTF-8 文本；取消返回 null。 */
export function registerTerminalTextIpc(window: BrowserWindow): () => void {
  ipcMain.handle(
    TERMINAL_IPC.saveText,
    async (_event, rawContent, rawDefaultName): Promise<IpcResult<string | null>> => {
      try {
        if (typeof rawContent !== 'string' || rawContent.length > CONTENT_MAX) {
          throw new Error(`终端内容必须是 0–${CONTENT_MAX} 字符的字符串`);
        }
        const defaultName = readString(rawDefaultName, '默认文件名', 200);
        let target = process.env.ETERM_SMOKE === '1' ? process.env.ETERM_SMOKE_TERMINAL_SAVE : undefined;
        if (!target) {
          const result = await dialog.showSaveDialog(window, {
            defaultPath: defaultName,
            filters: [{ name: t('terminal.saveFilter'), extensions: ['txt'] }],
          });
          if (result.canceled || !result.filePath) return success(null);
          target = result.filePath;
        }
        await writeFile(target, rawContent, 'utf8');
        return success(target);
      } catch (error) {
        return failure(error);
      }
    },
  );
  return () => ipcMain.removeHandler(TERMINAL_IPC.saveText);
}
