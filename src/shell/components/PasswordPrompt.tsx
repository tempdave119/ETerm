import { useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n/index.ts';
import type { ConnectionRecord } from '../../shared/ipc.ts';

interface PasswordPromptProps {
  connection: ConnectionRecord;
  onCancel(): void;
  onSubmit(password: string, remember: boolean): void;
}

/**
 * 连接前询问密码：只在连接没存过密码时出现。
 * 默认不勾「记住」，输入的密码只用于本次连接，不落盘。
 */
export function PasswordPrompt({ connection, onCancel, onSubmit }: PasswordPromptProps) {
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const target = `${connection.username ?? ''}@${connection.host ?? ''}:${connection.port ?? 22}`;

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal modal--compact"
        role="dialog"
        aria-modal="true"
        aria-label={t('connect.passwordTitle')}
      >
        <h2 className="modal__title">{t('connect.passwordTitle')}</h2>
        <div className="form-body">
          <p className="form-hint">{`${connection.name} · ${target}`}</p>
          <div className="form-row">
            <label htmlFor="connect-password">{t('connection.password')}</label>
            <input
              id="connect-password"
              ref={inputRef}
              type="password"
              value={password}
              placeholder={t('connection.passwordPlaceholder')}
              data-testid="connect-password-input"
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                if (password) onSubmit(password, remember);
              }}
            />
          </div>
          <label className="connect-remember">
            <input
              type="checkbox"
              checked={remember}
              data-testid="connect-password-remember"
              onChange={(event) => setRemember(event.target.checked)}
            />
            {t('connect.passwordRemember')}
          </label>
        </div>
        <div className="modal__actions">
          <button className="button" type="button" onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button
            className="button button--primary"
            type="button"
            disabled={!password}
            data-testid="connect-password-submit"
            onClick={() => onSubmit(password, remember)}
          >
            {t('connect.passwordConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}