import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { SecretCodec } from '../services/credentials/store.ts';

export const CREDENTIAL_KEY_FILE = 'credentials.key';

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PREFIX = 'gcm1:';

export interface LocalKeyCodecOptions {
  baseDir: string;
  /** 旧版 safeStorage 密文解密器：只用于读取旧条目并迁移，不再用于新写入。 */
  legacy: SecretCodec;
}

export interface LocalKeyCodec extends SecretCodec {
  reencrypt(payload: string, plain: string): Promise<string | null>;
}

/**
 * 应用自管密钥的凭据编解码：密钥是 <userData>/credentials.key（32 字节随机值，0600），
 * 密文为 AES-256-GCM，保存 `gcm1:<iv>:<tag>:<data>`。
 * ad-hoc 签名下 macOS 钥匙串无法稳定记住授权，safeStorage 改为只在首次读取旧密文时使用。
 */
export function createLocalKeyCodec(options: LocalKeyCodecOptions): LocalKeyCodec {
  const keyPath = join(options.baseDir, CREDENTIAL_KEY_FILE);
  let cachedKey: Buffer | null = null;

  async function readKey(): Promise<Buffer | null> {
    let raw: Buffer;
    try {
      raw = await readFile(keyPath);
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
    if (raw.length !== KEY_BYTES) {
      throw new Error(`凭据密钥文件损坏：期望 ${KEY_BYTES} 字节，实际 ${raw.length} 字节（${keyPath}）`);
    }
    return raw;
  }

  async function getKey(create: boolean): Promise<Buffer> {
    if (cachedKey) return cachedKey;
    let key = await readKey();
    if (!key && create) {
      await mkdir(dirname(keyPath), { recursive: true });
      const fresh = randomBytes(KEY_BYTES);
      try {
        await writeFile(keyPath, fresh, { flag: 'wx', mode: 0o600 });
        key = fresh;
      } catch (error) {
        if (!isAlreadyExists(error)) throw error;
        key = await readKey();
      }
    }
    if (!key) throw new Error(`凭据密钥文件不存在：${keyPath}`);
    cachedKey = key;
    return key;
  }

  async function encryptWithLocalKey(plain: string): Promise<string> {
    const key = await getKey(true);
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${data.toString('base64')}`;
  }

  async function decryptWithLocalKey(payload: string): Promise<string> {
    const parts = payload.slice(PREFIX.length).split(':');
    if (parts.length !== 3) throw new Error('凭据密文格式无效：期望 gcm1:<iv>:<tag>:<data>');
    const [ivPart, tagPart, dataPart] = parts as [string, string, string];
    const iv = Buffer.from(ivPart, 'base64');
    const tag = Buffer.from(tagPart, 'base64');
    const data = Buffer.from(dataPart, 'base64');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('凭据密文格式无效：IV 或认证标签长度不对');
    }
    const key = await getKey(false);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  }

  return {
    encrypt: encryptWithLocalKey,
    decrypt(payload) {
      if (payload.startsWith(PREFIX)) return decryptWithLocalKey(payload);
      return options.legacy.decrypt(payload);
    },
    reencrypt(payload, plain) {
      if (payload.startsWith(PREFIX)) return Promise.resolve(null);
      return encryptWithLocalKey(plain);
    },
  };
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'EEXIST';
}
