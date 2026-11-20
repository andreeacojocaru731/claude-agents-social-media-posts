-- ADR-0004 (US-17): switch the "no duplicate pictures" rule on. Idempotent: scripts/migrate.mjs re-runs every file.
--
-- SEC-22: this file lives in db/migrations/ ONLY because it ships in the same commit as the code that writes
-- content_hash and hash_key_version on every INSERT. Deploy order everywhere, fresh environments included: code first,
-- then this file. Reason: it makes both columns NOT NULL, so an older build (or a rollback past US-17) fails every
-- upload. A rollback commit must move it back to db/pending/ (see ROLLBACK below).
--
-- GUARDED: on a database that still has pictures without a fingerprint, or pre-existing duplicates, it raises the
-- distinct SQLSTATE PV017 with COUNTS ONLY (never hashes or ids) before changing anything, and nothing in this file is
-- applied. scripts/migrate.mjs reports PV017 as "deferred", keeps applying later files and exits with code 2.
-- Fix: run `npm run db:backfill-hashes`, resolve the groups it reports (normal delete), then `npm run db:migrate` again.
-- On an empty/fresh database it applies immediately.
-- No later migration may depend on this file: it can stay deferred on an existing database for a while.
--
-- Fails fast instead of queueing gallery traffic behind the lock (SEC-28): lock_timeout 5s (SQLSTATE 55P03) and
-- statement_timeout 60s (57014). Both are transaction-local: migrate.mjs sends the file as one multi-statement query,
-- which PostgreSQL (10+) runs as one implicit transaction, so SET LOCAL applies to the DO block and is then discarded.
-- If it times out, run `npm run db:migrate` again when traffic is low.
--
-- ROLLBACK (run BEFORE rolling the app code back past US-17; owner runs it by hand, e.g. in psql):
--   ALTER TABLE pictures ALTER COLUMN content_hash DROP NOT NULL, ALTER COLUMN hash_key_version DROP NOT NULL;
--   DROP INDEX IF EXISTS pictures_content_hash_key;
-- Then `npm run db:migrate` re-creates the non-unique lookup index from 004. Uniqueness is OFF after a rollback.
-- If this file is still in db/migrations/ it will switch the rule on again at the next db:migrate on a clean
-- database, so move it back to db/pending/ in the rollback commit.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
DECLARE
  missing bigint;
  dup_groups bigint;
BEGIN
  -- Rule already on: the global index from this file, or the per-user index that replaces it with US-6 (ADR-0004 s. 8).
  IF to_regclass('pictures_content_hash_key') IS NOT NULL
     OR to_regclass('pictures_user_content_hash_key') IS NOT NULL THEN
    RETURN;
  END IF;

  -- No insert may slip in between the check and the index build. Bounded by lock_timeout above.
  LOCK TABLE pictures IN ACCESS EXCLUSIVE MODE;

  SELECT count(*) INTO missing FROM pictures WHERE content_hash IS NULL;
  SELECT count(*) INTO dup_groups
    FROM (SELECT 1 FROM pictures WHERE content_hash IS NOT NULL GROUP BY content_hash HAVING count(*) > 1) g;

  IF missing > 0 OR dup_groups > 0 THEN
    RAISE EXCEPTION 'US-17 uniqueness rule NOT applied: % picture(s) without fingerprint, % duplicate group(s). Run "npm run db:backfill-hashes", resolve the groups it reports, then run "npm run db:migrate" again.',
      missing, dup_groups
      USING ERRCODE = 'PV017';
  END IF;

  CREATE UNIQUE INDEX pictures_content_hash_key ON pictures (content_hash);
  ALTER TABLE pictures ALTER COLUMN content_hash SET NOT NULL;
  ALTER TABLE pictures ALTER COLUMN hash_key_version SET NOT NULL;
  DROP INDEX IF EXISTS pictures_content_hash_idx;
END $$;
