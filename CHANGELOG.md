# Changelog

## [Unreleased]
### Added
- SVG upload: sanitised, minified (svgo), Brotli-compressed, then encrypted. Migration 002 adds `encoding`, `original_size_bytes`, `stored_size_bytes`.
- Stricter image-route headers (CSP sandbox, CORP, attachment for SVG).
- Keyset pagination on `GET /api/pictures`: `limit` 1-100 (default 24) and an opaque `cursor` (ADR-0003). Migration 003 adds the `(created_at DESC, id DESC)` index.
- "Load more" button in the gallery, and a loading skeleton while the first page loads.
- Noindex for user pictures: page metadata, `robots.txt` (disallows `/` and `/api/`) and `X-Robots-Tag: noindex, nofollow` on `/` and `/api/*` (ADR-0003).
- `lib/log.ts` (`logError`): server errors are logged with only the context, error name and pg error code.
- Baseline security headers on all responses: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Strict-Transport-Security`. Page CSP without `script-src` (SEC-09, partial: nonce-based `script-src` is a follow-up).
- `poweredByHeader` disabled. Error handler on the pg pool.
- Jest tests for pagination and logging. Playwright `e2e/gallery.spec.ts`.
- Test-database guard in `playwright.config.ts`: e2e refuses to run unless the database name contains "test".
- **US-17 "No duplicate pictures":** an upload that is an exact copy of a stored picture is refused with `409 { error, code: "duplicate", id }` and nothing is stored. SVGs are compared after sanitising. The title is ignored. The fingerprint is an HMAC-SHA256 keyed with a key derived from `ENCRYPTION_KEY` (HKDF), so the database alone cannot confirm a known file (ADR-0004).
- `GET /api/pictures/{id}`: metadata of one picture, same shape as a list item. Image columns are not read.
- Upload notice under the form: "You already have this picture..." with a **Show it** button that opens the stored picture without leaving the page. The wording depends on whether the stored title differs from the submitted one.
- Shared `PictureViewer` (used by the gallery and the upload notice) and `DeleteConfirm` (the US-7 confirmation, used by the gallery and the owner page).
- Owner page `/owner/duplicates` to review groups of identical pictures and delete copies. It is off unless `OWNER_TOOLS_ENABLED=1` is set in a non-production run outside Vercel. Otherwise it returns 404. It is not linked from the gallery.
- `npm run db:backfill-hashes` (`scripts/backfill-content-hash.mjs`): fills fingerprints for existing pictures and prints the groups of identical pictures. Needs `--yes`. Local databases only until SEC-06 is fixed.
- Migration 004 (`content_hash`, `hash_key_version`, transition lookup index, CHECK constraint).
- Migration 005 (unique index, both columns NOT NULL). It is guarded: on a database with pictures that lack a fingerprint or have duplicates, it is deferred with SQLSTATE `PV017` and changes nothing.
- `scripts/migrate.mjs`: a deferred migration no longer stops the later files. The run exits with code 2 and its last line is `US-17 uniqueness rule is NOT on`. A failing migration prints only the file name and SQLSTATE, never the pg `detail`, which can contain row values.
- Contrast token fixes: light `accent` is now `#4F46E5` (was `#6366F1`, about 4.47:1 with white text). New `danger-text` token: the dark-mode danger button uses dark text.
- Delete confirmation (US-7): Cancel is focused first, Escape and a click outside cancel, and the buttons are at least 44px.
- Gallery tiles have unique accessible names for untitled pictures and show the date added (US-9).
- Tagline reworded so the page no longer claims pictures are safe, private or protected (US-8).
- SVG display in the gallery at a sensible size, covered by e2e (US-13).
- Playwright `reuseExistingServer` is `false`: the e2e run never reuses a server on port 3100 (SEC-20, partly). The owner pass of the e2e suite runs with `E2E_OWNER=1`.

### Changed
- SVGs with nothing drawable after cleaning (no `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text` or `use` left, e.g. only an `<image>`) now get `400` with "This SVG has nothing the app can display. It may use images or text boxes that are removed for safety." instead of being stored as blank pictures. Pictures stored blank before this change are not changed. README, "SVG handling".
- `npm run db:backfill-hashes`: values in the `--env-file` file replace variables already set in the shell (SEC-29). Only the file name is printed.
- Upload form hint reads "The same picture can only be added once." The duplicate notice has a stronger tint. The owner page empty state reads "No exact copies found. You are all set."
- **BREAKING:** `POST /api/pictures` can now return `409` with `{ error, code, id }` for a picture that is already stored. Clients must treat 409 as "already stored", not as a failure.
- `addPicture` (service) returns `{ kind: "created" | "duplicate", id }` instead of an id.
- E2E helpers upload distinct bytes. A repeated file is now a 409.
- **Upgrade order matters.** Deploy the code first, then run `npm run db:migrate`. Migration 005 makes both new columns NOT NULL, so an older build fails every upload once it has applied. Until 005 is applied the rule is not guaranteed. The full steps are in the README, "Duplicate pictures".
- `GET /api/pictures/:id/image` sends `Cache-Control: private, no-store` (was `private, max-age=3600`).
- `GET /api/pictures` returns `{ items, nextCursor }` instead of an array (**BREAKING**).
- The gallery heading no longer shows a total count.
- `lib/crypto` imports `server-only`.

### Fixed
- Blank SVGs were stored as blank pictures, and every other blank SVG of the same size was then refused as "already in your gallery" (false duplicates). They are now refused with `400` (see Changed).
- Dev server opened by a network address (for example `http://192.168.x.x:3000`): "Add picture" reloaded the page and sent no upload. `next.config.ts` sets `allowedDevOrigins: ["192.168.*.*"]` (dev server only; `next build` and `next start` ignore it). Other addresses need their own entry. README, "Troubleshooting".
- SEC-32: `npm run db:backfill-hashes` accepts only a plain `postgres://` or `postgresql://` `DATABASE_URL` with one host and a database name. Query parameters are refused. `PGHOST`, `PGHOSTADDR`, `PGPORT`, `PGDATABASE`, `PGOPTIONS`, `PGSSLMODE`, `PGSSLNEGOTIATION` and `PGSERVICE` are ignored and reported. The connection uses explicit settings. The env-file path is no longer printed (only its file name).
- SEC-29: `?host=`-style overrides in `DATABASE_URL` are refused by the backfill script.
- Owner-pass e2e: `afterEach` re-creates the unique index `pictures_content_hash_key` on the test database after each test, because the test drops it.
- Impossible-date cursors (e.g. Feb 31) return 400 instead of 500 (SEC-19).
- The image route refuses stored MIME types outside the allowlist (part of SEC-08; AES-GCM AAD binding is still open).
- `.gitignore` uses `.env*` with `!.env.example`, so `.env.example` and `docker-compose.yml` are no longer ignored by mistake (SEC-16).
- docker-compose Postgres port is bound to `127.0.0.1` (SEC-16).

## [0.1.0] - 2026-11-20
### Added
- Upload, list, view and delete pictures.
- AES-256-GCM encryption of image bytes and titles in the backend before storage in PostgreSQL.
- Jest unit tests and Playwright e2e tests.
- AI team definition: project-owner, client, architect, ui-designer, automated-tester, technical-writer.
