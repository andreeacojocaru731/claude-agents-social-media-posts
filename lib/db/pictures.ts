import "server-only";
import { getPool } from "./index";

export type PictureRow = {
  id: string;
  title_enc: Buffer;
  title_iv: Buffer;
  title_tag: Buffer;
  image_enc: Buffer;
  image_iv: Buffer;
  image_tag: Buffer;
  mime_type: string;
  size_bytes: number; // size of the bytes served (after decoding)
  encoding: string; // 'raw' | 'br'
  original_size_bytes: number;
  stored_size_bytes: number;
  key_version: number;
  created_at: Date;
};

export type PictureMetaRow = Pick<
  PictureRow,
  "id" | "title_enc" | "title_iv" | "title_tag" | "mime_type" | "size_bytes" | "created_at"
>;

/** Row to insert. content_hash is the 32-byte keyed fingerprint (ADR-0004), asserted by the service before this call. */
export type NewPictureRow = Omit<PictureRow, "id" | "created_at"> & { content_hash: Buffer; hash_key_version: number };

/**
 * ADR-0004: `ON CONFLICT DO NOTHING` has no conflict target on purpose (it must work before and after the unique
 * index exists) and raises no error, so the hash never reaches a database log. Returns null when nothing was inserted.
 */
export async function insertPictureIfNew(r: NewPictureRow): Promise<string | null> {
  const { rows } = await getPool().query(
    `INSERT INTO pictures (title_enc,title_iv,title_tag,image_enc,image_iv,image_tag,mime_type,size_bytes,encoding,original_size_bytes,stored_size_bytes,key_version,content_hash,hash_key_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT DO NOTHING RETURNING id`,
    [
      r.title_enc, r.title_iv, r.title_tag, r.image_enc, r.image_iv, r.image_tag,
      r.mime_type, r.size_bytes, r.encoding, r.original_size_bytes, r.stored_size_bytes, r.key_version,
      r.content_hash, r.hash_key_version,
    ],
  );
  return rows[0]?.id ?? null;
}

/** Oldest picture with this fingerprint (during the transition old duplicates may exist). */
export async function findPictureIdByHash(hash: Buffer): Promise<string | null> {
  const { rows } = await getPool().query(
    `SELECT id FROM pictures WHERE content_hash = $1 ORDER BY created_at, id LIMIT 1`,
    [hash],
  );
  return rows[0]?.id ?? null;
}

export async function getPictureMeta(id: string): Promise<PictureMetaRow | null> {
  const { rows } = await getPool().query(
    `SELECT id,title_enc,title_iv,title_tag,mime_type,size_bytes,created_at FROM pictures WHERE id=$1`,
    [id],
  );
  return rows[0] ?? null;
}

export type DuplicateGroupRow = { ids: string[]; mime_types: string[]; dates: Date[] };

/** Owner page (ADR-0004 s. 10.2): groups of pictures with the same fingerprint. Ids, types and dates only; never the hash or titles. */
export async function listDuplicateGroups(limit: number): Promise<DuplicateGroupRow[]> {
  const { rows } = await getPool().query(
    `SELECT array_agg(id ORDER BY created_at, id) AS ids,
            array_agg(mime_type ORDER BY created_at, id) AS mime_types,
            array_agg(created_at ORDER BY created_at, id) AS dates
     FROM pictures WHERE content_hash IS NOT NULL
     GROUP BY content_hash HAVING count(*) > 1
     ORDER BY min(created_at) LIMIT $1`,
    [limit],
  );
  return rows;
}

/** Row for the paged list: `cursor_ts` is created_at as exact UTC text (microseconds) for the keyset cursor. */
export type PictureListRow = PictureMetaRow & { cursor_ts: string };
export type KeysetAfter = { ts: string; id: string };

// ADR-0003: keyset pagination, newest first. Excludes the heavy image columns. Static SQL, parameterised.
export async function listPictureMeta(limit: number, after?: KeysetAfter): Promise<PictureListRow[]> {
  const { rows } = after
    ? await getPool().query(
        `SELECT id,title_enc,title_iv,title_tag,mime_type,size_bytes,created_at,
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
         FROM pictures
         WHERE (created_at, id) < ($1::timestamptz, $2::uuid)
         ORDER BY created_at DESC, id DESC LIMIT $3`,
        [after.ts, after.id, limit],
      )
    : await getPool().query(
        `SELECT id,title_enc,title_iv,title_tag,mime_type,size_bytes,created_at,
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
         FROM pictures
         ORDER BY created_at DESC, id DESC LIMIT $1`,
        [limit],
      );
  return rows;
}

export async function getPictureRow(id: string): Promise<PictureRow | null> {
  const { rows } = await getPool().query(`SELECT * FROM pictures WHERE id=$1`, [id]);
  return rows[0] ?? null;
}

export async function deletePictureRow(id: string): Promise<boolean> {
  const r = await getPool().query(`DELETE FROM pictures WHERE id=$1`, [id]);
  return (r.rowCount ?? 0) > 0;
}
