import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CREDENTIAL_KEY_FILE, createLocalKeyCodec } from '../../src/host/local-key-codec.ts';
import type { SecretCodec } from '../../src/services/credentials/store.ts';

function makeLegacy() {
  const state = { encrypts: 0, decrypts: 0 };
  const codec: SecretCodec = {
    encrypt: async (plain) => {
      state.encrypts += 1;
      return Buffer.from(plain, 'utf8').toString('base64');
    },
    decrypt: async (payload) => {
      state.decrypts += 1;
      return Buffer.from(payload, 'base64').toString('utf8');
    },
  };
  return { codec, state };
}

async function createDir(): Promise<string> {
  const dir = join(process.cwd(), 'tmp', 'tests', `local-key-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

test('local_key_codec_roundtrip_and_key_file_is_owner_only', async () => {
  const dir = await createDir();
  const legacy = makeLegacy();
  const codec = createLocalKeyCodec({ baseDir: dir, legacy: legacy.codec });

  const payload = await codec.encrypt('p@ss:中文-密文');

  assert.ok(payload.startsWith('gcm1:'));
  assert.ok(!payload.includes('p@ss'));
  assert.equal(legacy.state.encrypts, 0, '新密文不应再走 safeStorage');
  assert.equal(legacy.state.decrypts, 0);

  const keyPath = join(dir, CREDENTIAL_KEY_FILE);
  const keyStat = await stat(keyPath);
  assert.equal(keyStat.mode & 0o777, 0o600);
  assert.equal((await readFile(keyPath)).length, 32);

  // 重载后从同一个密钥文件恢复明文，不触碰旧解密器。
  const fresh = createLocalKeyCodec({
    baseDir: dir,
    legacy: {
      encrypt: async () => {
        throw new Error('不应调用旧加密器');
      },
      decrypt: async () => {
        throw new Error('不应调用旧解密器');
      },
    },
  });
  assert.equal(await fresh.decrypt(payload), 'p@ss:中文-密文');
});

test('local_key_codec_rejects_tampered_payload_and_wrong_key', async () => {
  const dirA = await createDir();
  const dirB = await createDir();
  const legacy = makeLegacy();
  const codecA = createLocalKeyCodec({ baseDir: dirA, legacy: legacy.codec });
  const codecB = createLocalKeyCodec({ baseDir: dirB, legacy: legacy.codec });
  const payload = await codecA.encrypt('secret');
  await codecB.encrypt('other');

  await assert.rejects(codecB.decrypt(payload));

  const parts = payload.split(':');
  const dataPart = parts[3];
  assert.ok(dataPart);
  const data = Buffer.from(dataPart, 'base64');
  data[0] = (data[0] ?? 0) ^ 0x01;
  parts[3] = data.toString('base64');
  await assert.rejects(codecA.decrypt(parts.join(':')));
});

test('local_key_codec_reads_legacy_payload_and_reencrypts_to_local_key', async () => {
  const dir = await createDir();
  const legacy = makeLegacy();
  const codec = createLocalKeyCodec({ baseDir: dir, legacy: legacy.codec });
  const legacyPayload = await legacy.codec.encrypt('old-password');

  assert.equal(await codec.decrypt(legacyPayload), 'old-password');
  assert.equal(legacy.state.decrypts, 1);
  assert.equal(await codec.reencrypt(legacyPayload, 'old-password').then((p) => p?.startsWith('gcm1:')), true);
  assert.equal(await codec.reencrypt(await codec.encrypt('x'), 'x'), null);

  const upgraded = await codec.reencrypt(legacyPayload, 'old-password');
  assert.ok(upgraded);
  const fresh = createLocalKeyCodec({
    baseDir: dir,
    legacy: {
      encrypt: async () => {
        throw new Error('不应调用旧加密器');
      },
      decrypt: async () => {
        throw new Error('不应调用旧解密器');
      },
    },
  });
  assert.equal(await fresh.decrypt(upgraded), 'old-password');
});

test('local_key_codec_decrypt_missing_key_does_not_generate_new_key', async () => {
  const dirA = await createDir();
  const dirB = await createDir();
  const legacy = makeLegacy();
  const payload = await createLocalKeyCodec({ baseDir: dirA, legacy: legacy.codec }).encrypt('secret');
  const codecB = createLocalKeyCodec({ baseDir: dirB, legacy: legacy.codec });

  await assert.rejects(codecB.decrypt(payload), /凭据密钥文件不存在/);
  assert.equal(existsSync(join(dirB, CREDENTIAL_KEY_FILE)), false);

  await codecB.encrypt('next');
  assert.equal(existsSync(join(dirB, CREDENTIAL_KEY_FILE)), true);
});

test('local_key_codec_rejects_corrupt_key_file', async () => {
  const dir = await createDir();
  const legacy = makeLegacy();
  await writeFile(join(dir, CREDENTIAL_KEY_FILE), Buffer.from('too-short'), { mode: 0o600 });
  const codec = createLocalKeyCodec({ baseDir: dir, legacy: legacy.codec });

  await assert.rejects(codec.encrypt('secret'), /凭据密钥文件损坏：期望 32 字节，实际 9 字节/);
});
