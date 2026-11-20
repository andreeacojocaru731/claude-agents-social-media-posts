-- ADR-0003: keyset pagination on (created_at DESC, id DESC). Idempotent: scripts/migrate.mjs re-runs every file.
CREATE INDEX IF NOT EXISTS pictures_created_at_id_idx ON pictures (created_at DESC, id DESC);
