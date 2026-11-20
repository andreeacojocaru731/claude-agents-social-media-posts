import "server-only";
import { createHmac, hkdfSync } from "node:crypto";

// ADR-0004: keyed content fingerprint for duplicate detection. Standalone module: imports only node:crypto and
// server-only (no "@/" aliases), so scripts/backfill-content-hash.mjs can load it with Node's type stripping.

/**
 * Which ENCRYPTION_KEY version and fingerprint scheme produced a hash (stored in pictures.hash_key_version).
 *   1: ENCRYPTION_KEY v1, input = P (served bytes), HKDF info "picture-vault/content-hash/v1"
 *   2 (US-6): ENCRYPTION_KEY v1, input = user_id (16 bytes) || P
 * Only ever increases. Any ENCRYPTION_KEY rotation must recompute every fingerprint and bump this.
 */
export const HASH_KEY_VERSION = 1;

const INFO = "picture-vault/content-hash/v1";

/** HKDF-SHA256 of the master key with a label distinct from the AES use. Never the encryption key itself. */
export function deriveFingerprintKey(masterKey: Buffer): Buffer {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== 32) throw new Error("invalid key length");
  return Buffer.from(hkdfSync("sha256", masterKey, Buffer.alloc(0), INFO, 32));
}

/** HMAC-SHA256 (32 bytes) of the payload. Throws on a wrong-length key: an empty key would make this a plain hash. */
export function fingerprint(payload: Buffer, fpKey: Buffer): Buffer {
  if (!Buffer.isBuffer(fpKey) || fpKey.length !== 32) throw new Error("invalid key length");
  return createHmac("sha256", fpKey).update(payload).digest();
}
