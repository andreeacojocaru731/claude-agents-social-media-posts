import "server-only";
import { decrypt, decryptText, encrypt, encryptText, KEY_VERSION, loadKey } from "@/lib/crypto";
import { deriveFingerprintKey, fingerprint, HASH_KEY_VERSION } from "@/lib/crypto/fingerprint";
import {
  deletePictureRow,
  findPictureIdByHash,
  getPictureMeta,
  getPictureRow,
  insertPictureIfNew,
  listPictureMeta,
  type KeysetAfter,
  type PictureMetaRow,
} from "@/lib/db/pictures";
import {
  compress,
  decode,
  hasDrawableContent,
  sanitizeSvg,
  SvgRejectedError,
  SVG_BLANK_MESSAGE,
  SVG_REJECTED_MESSAGE,
} from "@/lib/services/svg";
import {
  ALLOWED_MIME,
  DEFAULT_PAGE_SIZE,
  idSchema,
  MAX_BYTES,
  MAX_SVG_INPUT_BYTES,
  sniffMime,
  type Encoding,
  type ListQuery,
} from "@/lib/validation";

export class ValidationError extends Error {}

export type PictureDto = { id: string; title: string; mimeType: string; sizeBytes: number; createdAt: string };

/** A duplicate is a normal result, not an error (ADR-0004): `id` is the picture that is already stored. */
export type AddResult = { kind: "created"; id: string } | { kind: "duplicate"; id: string };

export async function addPicture(bytes: Buffer, title: string): Promise<AddResult> {
  if (bytes.length === 0) throw new ValidationError("Please choose a picture.");
  if (bytes.length > MAX_BYTES) throw new ValidationError("Picture is too large (max 4MB).");
  const mime = sniffMime(bytes);
  if (!mime) throw new ValidationError("Only JPEG, PNG, WebP, GIF or SVG pictures are allowed.");

  // Raster formats are already compressed: store as-is. SVG: sanitise -> minify -> Brotli, THEN encrypt
  // (ciphertext is incompressible, so compression must come first).
  let payload = bytes;
  let encoding: Encoding = "raw";
  if (mime === "image/svg+xml") {
    if (bytes.length > MAX_SVG_INPUT_BYTES) throw new ValidationError("SVG is too large (max 2MB).");
    try {
      payload = sanitizeSvg(bytes);
    } catch (e) {
      if (e instanceof SvgRejectedError) throw new ValidationError(SVG_REJECTED_MESSAGE);
      throw e;
    }
    // Refuse (400) instead of storing a blank picture that would also look like a copy of every other blank one.
    if (!hasDrawableContent(payload)) throw new ValidationError(SVG_BLANK_MESSAGE);
  }
  const servedSize = payload.length;

  // ADR-0004: fingerprint of the exact bytes the image route will serve (SVG: the sanitised output), computed before
  // compression and encryption. A duplicate is answered here, before the expensive work.
  const hash = fingerprint(payload, deriveFingerprintKey(loadKey()));
  const existing = await findPictureIdByHash(hash);
  if (existing) return { kind: "duplicate", id: existing };

  if (mime === "image/svg+xml") {
    const c = compress(payload);
    payload = c.data;
    encoding = c.encoding;
  }

  const t = encryptText(title);
  const img = encrypt(payload);
  // SEC-26: a bad value must never reach the CHECK constraint (the DB server would log the failing row).
  if (hash.length !== 32 || !Number.isInteger(HASH_KEY_VERSION) || HASH_KEY_VERSION < 1) throw new Error("fingerprint invariant");
  const row = {
    title_enc: t.data,
    title_iv: t.iv,
    title_tag: t.tag,
    image_enc: img.data,
    image_iv: img.iv,
    image_tag: img.tag,
    mime_type: mime,
    size_bytes: servedSize,
    encoding,
    original_size_bytes: bytes.length,
    stored_size_bytes: img.data.length,
    key_version: KEY_VERSION,
    content_hash: hash,
    hash_key_version: HASH_KEY_VERSION,
  };

  // ON CONFLICT DO NOTHING: once the unique index exists, a parallel upload of the same file inserts nothing.
  const id = await insertPictureIfNew(row);
  if (id) return { kind: "created", id };
  const winner = await findPictureIdByHash(hash);
  if (winner) return { kind: "duplicate", id: winner };
  // The conflicting row was deleted in between: retry once.
  const retried = await insertPictureIfNew(row);
  if (retried) return { kind: "created", id: retried };
  throw new Error("insert failed");
}

export type PicturePage = { items: PictureDto[]; nextCursor: string | null };

const CURSOR_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export function encodeCursor(ts: string, id: string): string {
  return Buffer.from(`${ts}|${id}`, "utf8").toString("base64url");
}

/** Throws ValidationError for anything that is not a cursor we issued (shape-wise). */
export function decodeCursor(cursor: string): KeysetAfter {
  const [ts, id, ...rest] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  if (rest.length || !ts || !CURSOR_TS.test(ts) || !isRealTimestamp(ts) || !idSchema.safeParse(id).success) {
    throw new ValidationError("Invalid request.");
  }
  return { ts, id };
}

/** Date.parse rolls Feb 31 over to Mar 3; require the timestamp to survive a round trip and be year >= 1 (SEC-19). */
function isRealTimestamp(ts: string): boolean {
  const ms = Date.parse(ts);
  if (Number.isNaN(ms) || ts.startsWith("0000")) return false;
  return new Date(ms).toISOString().slice(0, 23) === ts.slice(0, 23);
}

function toDto(r: PictureMetaRow): PictureDto {
  return {
    id: r.id,
    title: decryptText({ data: r.title_enc, iv: r.title_iv, tag: r.title_tag }),
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    createdAt: r.created_at.toISOString(),
  };
}

/** One picture's metadata (same shape as a list item), or null. */
export async function getPictureById(id: string): Promise<PictureDto | null> {
  const r = await getPictureMeta(id);
  return r ? toDto(r) : null;
}

/** ADR-0003: one page of metadata, newest first. Only titles of the requested page are decrypted. */
export async function listPictures({ limit = DEFAULT_PAGE_SIZE, cursor }: Partial<ListQuery> = {}): Promise<PicturePage> {
  const after = cursor ? decodeCursor(cursor) : undefined;
  const rows = await listPictureMeta(limit + 1, after);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toDto),
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursor_ts, last.id) : null,
  };
}

export async function getPictureImage(id: string): Promise<{ bytes: Buffer; mime: string } | null> {
  const r = await getPictureRow(id);
  if (!r) return null;
  // SEC-08: never serve a stored type outside the allowlist (e.g. a tampered row saying text/html).
  if (!(ALLOWED_MIME as readonly string[]).includes(r.mime_type)) return null;
  const decrypted = decrypt({ data: r.image_enc, iv: r.image_iv, tag: r.image_tag });
  return { bytes: decode(decrypted, r.encoding ?? "raw", r.size_bytes), mime: r.mime_type };
}

export const removePicture = deletePictureRow;
