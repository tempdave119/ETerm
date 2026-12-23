import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalKeyCodec } from '../../src/host/local-key-codec.ts';
import { CredentialStore, type SecretCodec } from '../../src/services/credentials/store.ts';

const base64Codec: SecretCodec = {
  encrypt: async (plain) => Buffer.from(plain, 'utf8').toString('base64'),
  decrypt: async (payload) => Buffer.from(payload, 'base64').toString('utf8'),
};

async function createStore(codec: SecretCodec = base64Codec) {
  const dir = join(process.cwd(), 'tmp', 'tests', `credentials-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  return { dir, store: new CredentialStore({ baseDir: dir, codec, logger: () => {} }) };
}

test('credentials_set_and_get_roundtrip', async () => {
  const { store } = await createStore();

  await store.set('conn-1', 'password', 's3cret');
  const value = await store.get('conn-1', 'password');

  assert.equal(value, 's3cret');
});

test('credentials_missing_returns_null', async () => {
  const { store } = await createStore();

  assert.equal(await store.get('conn-1', 'password'), null);
});

test('credentials_file_is_encrypted_and_owner_only', async () => {
  const { dir, store } = await createStore();
  await store.set('conn-1', 'password', 'plain-text-password');

  const raw = await readFile(join(dir, 'credentials.json'), 'utf8');
  const mode = (await stat(join(dir, 'credentials.json'))).mode & 0o777;

  assert.ok(!raw.includes('plain-text-password'));
  assert.equal(mode, 0o600);
});

test('credentials_persist_after_reload', async () => {
  const { dir, store } = await createStore();
  await store.set('conn-1', 'passphrase', 'key-pass');

  const reloaded = new CredentialStore({ baseDir: dir, codec: base64Codec, logger: () => {} });

  assert.equal(await reloaded.get('conn-1', 'passphrase'), 'key-pass');
});

test('credentials_remove_and_remove_all', async () => {
  const { store } = await createStore();
  await store.set('conn-1', 'password', 'a');
  await store.set('conn-1', 'passphrase', 'b');
  await store.set('conn-2', 'password', 'c');

  await store.remove('conn-1', 'password');
  assert.equal(await store.get('conn-1', 'password'), null);
  assert.equal(await store.get('conn-1', 'passphrase'), 'b');

  await store.removeAll('conn-1');
  assert.equal(await store.get('conn-1', 'passphrase'), null);
  assert.equal(await store.get('conn-2', 'password'), 'c');
});

test('credentials_copy_all_duplicates_secrets_for_new_connection', async () => {
  const { store } = await createStore();
  await store.set('conn-1', 'password', 'pw');
  await store.set('conn-1', 'passphrase', 'pp');

  await store.copyAll('conn-1', 'conn-copy');

  assert.equal(await store.get('conn-copy', 'password'), 'pw');
  assert.equal(await store.get('conn-copy', 'passphrase'), 'pp');
  // 原连接不受影响，复制是独立的一分。
  assert.equal(await store.get('conn-1', 'password'), 'pw');
  await store.removeAll('conn-copy');
  assert.equal(await store.get('conn-1', 'password'), 'pw');
});

test('credentials_copy_all_skips_other_connections_and_same_id', async () => {
  const { store } = await createStore();
  await store.set('conn-1', 'password', 'one');
  await store.set('conn-2', 'password', 'two');

  await store.copyAll('conn-1', 'conn-1');
  assert.equal(await store.get('conn-1', 'password'), 'one');

  await store.copyAll('conn-1', 'conn-3');
  assert.equal(await store.get('conn-3', 'password'), 'one');
  // conn-2 的前缀不能被 conn-1 的复制命中。
  assert.equal(await store.get('conn-2', 'password'), 'two');
});

test('credentials_decrypt_failure_is_reported', async () => {
  const brokenCodec: SecretCodec = {
    encrypt: async () => 'not-decryptable',
    decrypt: async () => {
      throw new Error('keychain changed');
    },
  };
  const { store } = await createStore(brokenCodec);
  await store.set('conn-1', 'password', 'secret');

  await assert.rejects(store.get('conn-1', 'password'), /凭据解密失败/);
});

test('credentials_get_migrates_legacy_payload_to_local_key', async () => {
  const dir = join(process.cwd(), 'tmp', 'tests', `credentials-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  const legacyPayload = Buffer.from('old-password', 'utf8').toString('base64');
  await writeFile(
    join(dir, 'credentials.json'),
    JSON.stringify({ version: 1, entries: { 'conn-1:password': legacyPayload } }),
  );
  const legacyReads = { count: 0 };
  const codec = createLocalKeyCodec({
    baseDir: dir,
    legacy: {
      encrypt: async (plain) => Buffer.from(plain, 'utf8').toString('base64'),
      decrypt: async (payload) => {
        legacyReads.count += 1;
        return Buffer.from(payload, 'base64').toString('utf8');
      },
    },
  });
  const store = new CredentialStore({ baseDir: dir, codec, logger: () => {} });

  assert.equal(await store.get('conn-1', 'password'), 'old-password');
  assert.equal(legacyReads.count, 1);

  const raw = await readFile(join(dir, 'credentials.json'), 'utf8');
  const entries = JSON.parse(raw).entries as Record<string, string>;
  assert.ok(entries['conn-1:password']?.startsWith('gcm1:'));
  assert.ok(!raw.includes('old-password'));

  // 第二次读取直接走本地密钥，不再调用旧 safeStorage 解密器。
  assert.equal(await store.get('conn-1', 'password'), 'old-password');
  assert.equal(legacyReads.count, 1);

  const reloaded = new CredentialStore({
    baseDir: dir,
    codec: createLocalKeyCodec({
      baseDir: dir,
      legacy: {
        encrypt: async () => {
          throw new Error('不应调用旧加密器');
        },
        decrypt: async () => {
          throw new Error('不应调用旧解密器');
        },
      },
    }),
    logger: () => {},
  });
  assert.equal(await reloaded.get('conn-1', 'password'), 'old-password');
});

test('credentials_migration_error_keeps_read_available_and_logs', async () => {
  const dir = join(process.cwd(), 'tmp', 'tests', `credentials-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  const legacyPayload = Buffer.from('old-password', 'utf8').toString('base64');
  await writeFile(
    join(dir, 'credentials.json'),
    JSON.stringify({ version: 1, entries: { 'conn-1:password': legacyPayload } }),
  );
  const logs: string[] = [];
  const codec: SecretCodec = {
    encrypt: async (plain) => Buffer.from(plain, 'utf8').toString('base64'),
    decrypt: async () => 'old-password',
    reencrypt: async () => {
      throw new Error('disk full');
    },
  };
  const store = new CredentialStore({ baseDir: dir, codec, logger: (message) => logs.push(message) });

  assert.equal(await store.get('conn-1', 'password'), 'old-password');
  assert.ok(logs.some((line) => line.includes('凭据迁移加密失败')));
});
