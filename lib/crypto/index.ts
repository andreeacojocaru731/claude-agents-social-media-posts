import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const KEY_VERSION = 1;

export type Encrypted = { data: Buffer; iv: Buffer; tag: Buffer };

export function loadKey(raw = process.env.ENCRYPTION_KEY): Buffer {
  if (!raw) throw new Error("ENCRYPTION_KEY is not set");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  return key;
}

export function encrypt(plain: Buffer, key = loadKey()): Encrypted {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { data, iv, tag: cipher.getAuthTag() };
}

export function decrypt({ data, iv, tag }: Encrypted, key = loadKey()): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

export const encryptText = (s: string, key?: Buffer) => encrypt(Buffer.from(s, "utf8"), key);
export const decryptText = (e: Encrypted, key?: Buffer) => decrypt(e, key).toString("utf8");
