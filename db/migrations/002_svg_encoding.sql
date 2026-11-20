-- ADR-0002: store compressed payloads. Idempotent: scripts/migrate.mjs re-runs every file.
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS encoding TEXT NOT NULL DEFAULT 'raw';
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS original_size_bytes INTEGER;
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS stored_size_bytes INTEGER;
UPDATE pictures SET original_size_bytes = size_bytes WHERE original_size_bytes IS NULL;
UPDATE pictures SET stored_size_bytes = octet_length(image_enc) WHERE stored_size_bytes IS NULL;
ALTER TABLE pictures ALTER COLUMN original_size_bytes SET NOT NULL;
ALTER TABLE pictures ALTER COLUMN stored_size_bytes SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pictures_encoding_chk') THEN
    ALTER TABLE pictures ADD CONSTRAINT pictures_encoding_chk CHECK (encoding IN ('raw','br'));
  END IF;
END $$;
