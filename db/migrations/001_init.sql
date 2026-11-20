CREATE TABLE IF NOT EXISTS pictures (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_enc    BYTEA NOT NULL,
  title_iv     BYTEA NOT NULL,
  title_tag    BYTEA NOT NULL,
  image_enc    BYTEA NOT NULL,
  image_iv     BYTEA NOT NULL,
  image_tag    BYTEA NOT NULL,
  mime_type    TEXT  NOT NULL,
  size_bytes   INTEGER NOT NULL,
  key_version  SMALLINT NOT NULL DEFAULT 1,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pictures_created_at_idx ON pictures (created_at DESC);
