import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionLocaleEnv } from '../../src/host/session-env.ts';

const KEYS = ['LANG', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES'] as const;

function withEnv(values: Partial<Record<(typeof KEYS)[number], string>>, run: () => void): void {
  const saved = new Map<string, string | undefined>();
  for (const key of KEYS) {
    saved.set(key, process.env[key]);
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const key of KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('本地有 LANG 时原样转发', () => {
  withEnv({ LANG: 'zh_CN.UTF-8' }, () => {
    assert.deepEqual(sessionLocaleEnv(), { LANG: 'zh_CN.UTF-8' });
  });
});

test('LC_* 一并转发，顺序不影响结果', () => {
  withEnv({ LANG: 'zh_CN.UTF-8', LC_MESSAGES: 'en_US.UTF-8' }, () => {
    assert.deepEqual(sessionLocaleEnv(), { LANG: 'zh_CN.UTF-8', LC_MESSAGES: 'en_US.UTF-8' });
  });
});

test('本地没有 locale 变量时用 UTF-8 兜底', () => {
  withEnv({}, () => {
    assert.deepEqual(sessionLocaleEnv(), { LC_CTYPE: 'en_US.UTF-8' });
  });
});

test('空字符串不算有效 locale', () => {
  withEnv({ LANG: '   ', LC_ALL: '' }, () => {
    assert.deepEqual(sessionLocaleEnv(), { LC_CTYPE: 'en_US.UTF-8' });
  });
});