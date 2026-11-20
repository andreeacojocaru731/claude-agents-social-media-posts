-- ADR-0004 (US-17): keyed content fingerprint (HMAC-SHA256, 32 bytes) for duplicate detection.
-- Idempotent: scripts/migrate.mjs re-runs every file. Additive and nullable, so code without US-17 keeps working.
-- Old rows are filled by `npm run db:backfill-hashes`; new rows by the app. Uniqueness is switched on by 005 (guarded).
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS content_hash BYTEA;
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS hash_key_version SMALLINT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pictures_content_hash_chk') THEN
    ALTER TABLE pictures ADD CONSTRAINT pictures_content_hash_chk CHECK (
      (content_hash IS NULL AND hash_key_version IS NULL)
      OR (octet_length(content_hash) = 32 AND hash_key_version >= 1)
    );
  END IF;
  -- Transition lookup index. Not recreated once 005 has replaced it with the unique index.
  IF to_regclass('pictures_content_hash_key') IS NULL THEN
    CREATE INDEX IF NOT EXISTS pictures_content_hash_idx ON pictures (content_hash);
  END IF;
END $$;
