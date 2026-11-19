import { ipcMain } from 'electron';
import { normalizeError } from '../core/errors.ts';
import type { SessionService } from '../core/session-service.ts';
import { CONNECTION_IPC, type IpcResult, type OpenedSession } from '../shared/ipc.ts';
import { readInteger, readRecord, readString } from './validate.ts';
import { resolveOpenOptions, type ResolveOptions, type ResolverDeps } from './resolve-connection.ts';
import { sessionLocaleEnv } from './session-env.ts';

export function registerConnectionOpenIpc(sessions: SessionService, deps: ResolverDeps): () => void {
  ipcMain.handle(CONNECTION_IPC.open, async (_event, raw): Promise<IpcResult<OpenedSession>> => {
    try {
      const value = readRecord(raw, '连接会话参数');
      const options: ResolveOptions = {
        connectionId: readString(value.connectionId, 'connectionId', 64),
        cols: readInteger(value.cols, 'cols', 2, 1000),
        rows: readInteger(value.rows, 'rows', 1, 1000),
      };
      // 连接时临时输入的密码：只做结构与长度校验，不进日志。
      if (value.secrets !== undefined && value.secrets !== null) {
        const secrets = readRecord(value.secrets, '连接凭据');
        if (secrets.password !== undefined) {
          options.secrets = { password: readString(secrets.password, 'password', 1024) };
        }
      }
      const resolved = await resolveOpenOptions(options, deps);
      // 与连接参数无关的本地环境：locale 不带上，远端会落到 C locale，中文全变转义。
      resolved.env = sessionLocaleEnv();
      return { ok: true, value: await sessions.open(resolved) };
    } catch (error) {
      return { ok: false, error: normalizeError(error).toInfo() };
    }
  });

  return () => ipcMain.removeHandler(CONNECTION_IPC.open);
}
