# Picture Vault

Add, save and view pictures. Images and titles are **encrypted by the backend (AES-256-GCM)** before they are stored in PostgreSQL.

Stack: Next.js (App Router, TypeScript, Tailwind) - Route Handlers on Node.js - PostgreSQL - Jest - Playwright - Figma - Vercel.

> **Not ready for public deployment.** There is no authentication yet (SEC-01). SVG cleaning limits (SEC-02) and rate limiting (SEC-03) are also open. See [docs/security/findings.md](docs/security/findings.md).

## Prerequisites
- Node.js 20+ (`npm run db:backfill-hashes` needs Node.js 22.18+, see [Duplicate pictures](#duplicate-pictures))
- PostgreSQL 14+: a local install, or `docker compose up -d` with [docker-compose.yml](docker-compose.yml) (runs Postgres 16 and creates the `picture_vault` database)

## Setup
```bash
npm install
cp .env.example .env.local      # then edit it
npm run gen:key                 # paste the output into ENCRYPTION_KEY
npm run db:migrate              # creates the tables and indexes
npm run dev                     # http://localhost:3000
```
`db:migrate` reads `.env.local` (then `.env`), the same file `npm run dev` uses. Without Docker, create the database first: `createdb picture_vault`.

**Existing dev database:** after pulling the gallery pagination change, run `npm run db:migrate` again. It applies `003_gallery_pagination.sql` (adds an index). Every migration is idempotent, so re-running is safe.

**Existing dev database with pictures, after pulling US-17:** follow [Upgrade order](#upgrade-order-existing-databases). A `db:migrate` run that exits with code 2 is expected there.

## Environment variables
Never commit `.env*` files. Only `.env.example` is tracked by git. Never write a secret value into the docs, a ticket or a commit.

| Name | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | `.env.local`, `.env.test`, or the shell | Postgres connection string. Local hosts (`localhost`, `127.0.0.1`) connect without TLS. Other hosts use TLS without certificate checks (SEC-06). |
| `ENCRYPTION_KEY` | same | 32 random bytes, base64. Create it with `npm run gen:key`. **Losing it makes stored pictures unreadable.** The duplicate check derives its key from it too. |
| `OWNER_TOOLS_ENABLED` | the shell, for one local owner session | Set to exactly `1` to open `/owner/duplicates`. Any other value keeps the page off. The page is also off when `NODE_ENV=production` or `VERCEL` is set. Do not put it in a `.env*` file. |
| `E2E_OWNER` | the shell, for one e2e run | Set to exactly `1` to run the owner pass of the e2e suite (see [Tests](#tests)). |

### ENCRYPTION_KEY per environment
- Use **one key per environment**: development, test, preview and production each get their own key.
- Generate a key with `npm run gen:key`, or with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
- **Never copy the production key to another environment.** Two environments with the same key make their duplicate fingerprints comparable.
- On Vercel, set `ENCRYPTION_KEY` as a **Sensitive** variable.
- If an owner session needs the production key on disk, **remove it after the session**: delete the file that holds it, and clear the shell variable (`Remove-Item Env:ENCRYPTION_KEY` in PowerShell, `unset ENCRYPTION_KEY` in bash).

### Database logging (recommended)
Bind parameters are logged in full by default. The duplicate check sends the fingerprint as a parameter. Where your Postgres provider allows it, set:

```
log_statement = none
log_parameter_max_length = 0
log_parameter_max_length_on_error = 0
```

Do not use `log_min_duration_statement` with parameters. `log_parameter_max_length_on_error` needs PostgreSQL 16 or later; skip it on older versions.

## Tests
```bash
npm test            # Jest unit tests (no database needed)
npm run test:e2e    # Playwright (needs the test database, see below)
```
First time only, install the browser: `npx playwright install chromium`.

### Test database for e2e
The e2e suite **deletes every picture** in the database it talks to, before each test. Always use a separate database.

1. Create `picture_vault_test` on the same Postgres server:
   ```bash
   docker compose exec db createdb -U postgres picture_vault_test   # Docker
   createdb picture_vault_test                                     # local Postgres
   ```
2. Create `.env.test` in the project root (ignored by git). Use your own user and password, and a key that is separate from the dev key:
   ```bash
   DATABASE_URL=postgres://<user>:<password>@localhost:5432/picture_vault_test
   ENCRYPTION_KEY=<base64 key>
   ```
   Generate the key with `npm run gen:key`.
3. Apply the migrations to the test database. `db:migrate` does not read `.env.test`, so set `DATABASE_URL` for this command only. A variable already set in the shell takes priority over `.env.local`.

   PowerShell:
   ```powershell
   $env:DATABASE_URL = "postgres://<user>:<password>@localhost:5432/picture_vault_test"
   npm run db:migrate
   Remove-Item Env:DATABASE_URL
   ```
   Bash:
   ```bash
   DATABASE_URL="postgres://<user>:<password>@localhost:5432/picture_vault_test" npm run db:migrate
   ```
   On an empty test database every file applies, including 005, so the test database has the uniqueness rule on.
4. Stop `npm run dev` **only if it runs in this project folder**. Next does not allow a second dev server in the same folder. The e2e server uses port 3100, not 3000.
5. Run the suite:
   ```bash
   npm run test:e2e
   ```
   Playwright starts its own server on port 3100 (`npm run dev -- -p 3100`) with `DATABASE_URL` and `ENCRYPTION_KEY` from `.env.test`.

**Guards**
- `playwright.config.ts` refuses to run unless the database name in `DATABASE_URL` contains `test` (case-insensitive). The guard only checks the name.
- Playwright **never reuses a server** that is already on port 3100 (`reuseExistingServer: false`, SEC-20). If something listens on port 3100, the run fails before it deletes anything. Stop that process first.

### Owner pass of the e2e suite
The owner page tests are skipped unless `E2E_OWNER=1`. With it set, the e2e server starts with `OWNER_TOOLS_ENABLED=1`, and the normal 404 test is skipped.

PowerShell:
```powershell
$env:E2E_OWNER = '1'
npm run test:e2e -- e2e/duplicates.spec.ts -g "owner page"
Remove-Item Env:E2E_OWNER
```
Bash:
```bash
E2E_OWNER=1 npm run test:e2e -- e2e/duplicates.spec.ts -g "owner page"
```

The owner pass **drops the unique index `pictures_content_hash_key` on the test database** to create a duplicate, and re-creates it after each test. It also deletes every picture. It uses the same test-database guard as the rest of the suite. Never point `DATABASE_URL` at a database whose name does not contain `test`.

## SVG handling
SVGs are sanitised (allowlist; DTDs, scripts, event handlers and external references removed), minified with svgo, Brotli-compressed, **then** encrypted. Raster formats are stored as-is because they are already compressed. Run `npm run db:migrate` to add the `encoding` columns. Details: [ADR-0002](docs/adr/0002-svg-support.md).

### What the cleaner removes
- **Elements** that are not on the allowlist, together with everything inside them. Examples: `<image>`, `<foreignObject>`, `<script>`, `<a>`, `<iframe>`.
- **Attributes**: event handlers (`on*`), attributes outside the allowed set, `href` values that are not a `#` reference, and values with `javascript:`, `vbscript:`, `data:`, `@import`, `expression(` or a `url(` that is not a local `#` reference.
- **`<style>`**: the CSS is emptied if it contains one of the values above.
- **Whole file refused (400)**: a DTD or entity declaration, not parseable, a root element that is not `<svg>`, too many elements, or an empty or too large result.

### Blank SVGs are refused
If nothing drawable is left after cleaning (`path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text` or `use`), the upload is refused with `400` and nothing is stored:

> This SVG has nothing the app can display. It may use images or text boxes that are removed for safety.

Before this rule, such a file was stored as a blank picture, and every other blank SVG of the same size was then refused as "already in your gallery". Pictures stored blank before this rule are not changed.

### Limit: partly stripped SVGs
An SVG where only part of the content is removed is still stored. For example, a `<rect>` plus an `<image>` is stored as the rectangle only. Two such SVGs that differ only in the removed part clean to the same output, so the second one is refused as already in your gallery. Delete the stored picture if you need to upload the other one.

## Duplicate pictures
An upload that is an exact copy of a picture already in the gallery is refused. Nothing is stored. The upload form shows a notice with a **Show it** button that opens the stored picture. Decision record: [ADR-0004](docs/adr/0004-duplicate-detection.md).

### What counts as a duplicate
- **Exact copies only.** JPEG, PNG, WebP and GIF files are duplicates only if every byte is the same.
- **SVG:** two files are duplicates when they are the same **after cleaning** (sanitising), which is the output the app stores. Removed content, such as a script or an image, does not make two SVGs different (see [SVG handling](#svg-handling)).
- **Resized, re-compressed, re-saved or cropped copies are different files.** They are stored as new pictures.
- **The title is ignored.** The same file with another title is refused, and the stored picture keeps its title.
- **Deleting a picture removes it from the check.** The same file can be uploaded again after that.
- The check covers the whole database. There are no accounts yet (SEC-01).

### How the check is stored
The app stores a keyed fingerprint (HMAC-SHA256) of the bytes it serves, not a plain hash. The key is derived from `ENCRYPTION_KEY`. Someone who can read the database cannot confirm that a known file is stored without that key.

### The rule is not on until migration 005 is applied
Until 005 is applied, duplicates are refused **on a best-effort basis only**. The check misses pictures that do not have a fingerprint yet, and two uploads of the same file at the same moment can both be stored. The database enforces the rule once 005 has been applied.

### Upgrade order (existing databases)
Run the steps in this order.

1. **Deploy the code** (Vercel, or your local build).
   Between this step and step 2, uploads fail with "Could not save the picture.", because the new code uses columns that step 2 creates. Run step 2 right after the deploy.

2. **Apply the migrations:**
   ```bash
   npm run db:migrate
   ```
   - Exit code **0**, last line `applied 005_content_hash_unique.sql`: the database was empty, and the rule is on.
   - Exit code **2**, last line `US-17 uniqueness rule is NOT on`: **expected** on a database with pictures. Migration 004 is applied. Migration 005 is deferred, with a line such as `deferred 005_content_hash_unique.sql: US-17 uniqueness rule NOT applied: 12 picture(s) without fingerprint, 2 duplicate group(s). ...`. Later files are still applied.

3. **Fill in the fingerprints of existing pictures:**
   ```bash
   npm run db:backfill-hashes -- --yes
   ```
   The script reads each stored picture, computes its fingerprint and writes only `content_hash` and `hash_key_version`. It never changes images, titles or dates, and it deletes nothing. It prints every group of identical pictures: the id, the date added (UTC), the type and an image link.

   Options:

   | Option | Default | Meaning |
   |---|---|---|
   | `--yes` | not set | **Required.** Without it the script prints the target and exits 1 without touching the database. |
   | `--env-file <path>` | `.env.local`, then `.env` | Load only this file. Only its file name is printed, never the path. Values in this file replace variables already set in the shell (SEC-29). |
   | `--batch <1-100>` | `20` | Pictures per batch. Lower it on a small machine. |
   | `--base-url <http(s) origin>` | `http://127.0.0.1:3000` | Origin used in the image links of the report. Credentials are refused. |

   **Local databases only.** Until the SEC-06 TLS fix lands, the script refuses any host other than `localhost`, `127.0.0.1` and `::1` (`Hosted databases need the SEC-06 TLS fix first.`). Run the upgrade on a local copy of the data, not on a hosted database that already has pictures.

   **Connection rules (SEC-29, SEC-32).** `DATABASE_URL` must be a plain `postgres://` or `postgresql://` URL with one host and a database name. Query parameters (for example `?host=` or `?sslmode=`) are refused. The connection uses only the settings in `DATABASE_URL`. The variables `PGHOST`, `PGHOSTADDR`, `PGPORT`, `PGDATABASE`, `PGOPTIONS`, `PGSSLMODE`, `PGSSLNEGOTIATION` and `PGSERVICE` are ignored, and the script prints the names it found.

4. **Resolve the groups on the owner page.** Start the dev server for the owner session:

   Bash:
   ```bash
   OWNER_TOOLS_ENABLED=1 npm run dev -- -H 127.0.0.1
   ```

   PowerShell:
   ```powershell
   $env:OWNER_TOOLS_ENABLED='1'; npm run dev -- -H 127.0.0.1
   ```

   Command Prompt (cmd):
   ```bat
   set "OWNER_TOOLS_ENABLED=1" && npm run dev -- -H 127.0.0.1
   ```
   The PowerShell form does not work in cmd. The quotes in the cmd form set the value to exactly `1`, with no trailing space.

   Open `http://127.0.0.1:3000/owner/duplicates`. Each group shows its pictures side by side. Delete the copies you do not want, and keep at least one picture per group.
   - There is one Delete button per picture. It uses the same confirmation as the gallery.
   - There is no bulk delete, no merge and no "keep this one". Deleting the last picture of a group asks for a second confirmation.
   - `-H 127.0.0.1` keeps the development server off your network.
   - The page returns **404 by design** in production builds, on `next start`, and on every Vercel deployment.

   When you are done, stop the dev server and clear the variable in the same window:
- PowerShell: `Remove-Item Env:OWNER_TOOLS_ENABLED`
- Command Prompt (cmd): `set OWNER_TOOLS_ENABLED=`
- Bash: `unset OWNER_TOOLS_ENABLED`

5. **Run the backfill again** until it reports no groups:
   ```bash
   npm run db:backfill-hashes -- --yes
   ```
   Wait for `No duplicates left. You can now apply the uniqueness migration: ...` and exit code 0. Other results are listed under [Exit codes](#exit-codes).

6. **Apply the uniqueness migration:**
   ```bash
   npm run db:migrate
   ```
   Expect `applied 005_content_hash_unique.sql` and exit code 0. The rule is on.

**Until step 6 succeeds, the rule is not guaranteed.** Do not treat the upgrade as finished before that.

**Later migrations must not assume 005 has been applied.** On an existing database it can stay deferred for a while.

### Exit codes
`npm run db:migrate`:

| Exit code | Meaning |
|---|---|
| `0` | Every file applied. On an empty database that includes 005, and the rule is on. |
| `1` | Failure: `DATABASE_URL` is not set, the connection failed, or a migration failed. The output shows the file name and SQLSTATE only. For `55P03` or `57014` the table was busy: run `npm run db:migrate` again when traffic is low. |
| `2` | 005 is deferred because pictures lack a fingerprint or duplicates exist. Later files were still applied. The last line is `US-17 uniqueness rule is NOT on`. |

`npm run db:backfill-hashes -- --yes`:

| Exit code | Meaning |
|---|---|
| `0` | Clean. `No duplicates left...` (the index is not on yet) or `The uniqueness rule is ON.` |
| `1` | Refused or failed: `--yes` missing, invalid option, `DATABASE_URL` missing or invalid (not a `postgres://` or `postgresql://` URL, no database name, or query parameters), a hosted host, `Run npm run db:migrate first.`, `ENCRYPTION_KEY` missing or invalid, or `Backfill failed (<code>).` |
| `2` | Work left. `N picture(s) could not be fingerprinted` (unreadable or still NULL; the ids are listed, and the rule stays off), `N picture(s) changed during the run; run this script again.`, or `N group(s) still need your decision`. |

The scripts never print passwords, keys, hashes, titles, image bytes or database error details.

### Rollback
Roll back only when the app code must go back past US-17.

1. Run these statements against the database (psql or another client that uses `DATABASE_URL`):
   ```sql
   ALTER TABLE pictures ALTER COLUMN content_hash DROP NOT NULL, ALTER COLUMN hash_key_version DROP NOT NULL;
   DROP INDEX IF EXISTS pictures_content_hash_key;
   ```
2. Move `db/migrations/005_content_hash_unique.sql` to `db/pending/` (create the folder if it does not exist). Do this in the rollback commit. Otherwise the next `npm run db:migrate` on a clean database switches the rule on again.
3. Roll back the code.
4. Run `npm run db:migrate`. It re-creates the non-unique index from 004.

Uniqueness is **off** after a rollback.

## API
| Method | Path | Notes |
|---|---|---|
| GET | `/api/pictures?limit=24&cursor=` | Newest first, paged. `limit` is 1-100 (default 24). Returns `{ items, nextCursor }`. Pass `nextCursor` as `cursor` to get the next page; it is `null` on the last page. Titles are decrypted, no image bytes. `400 {error}` for an invalid query. |
| POST | `/api/pictures` | `multipart/form-data`: `file` (JPEG/PNG/WebP/GIF/SVG, max 4MB; SVG max 2MB), `title` (optional, max 120) -> `201 {id}` / `400 {error}` (invalid file, or an SVG with nothing to display, see [SVG handling](#svg-handling)) / `409 {error, code, id}` when the same picture is already stored (duplicate detection, see above) |
| GET | `/api/pictures/:id` | Metadata of one picture (same shape as a list item). `404 {error}` when it does not exist. |
| GET | `/api/pictures/:id/image` | Decrypted image bytes, `Cache-Control: private, no-store`. SVG is sent with a sandbox CSP and as an attachment |
| DELETE | `/api/pictures/:id` | `204` / `404` |

Full contract (payloads, errors, headers): [docs/api/pictures.md](docs/api/pictures.md).

## Deploy to Vercel
Do not make the deployment public until SEC-01, SEC-02 and SEC-03 are closed. Until then, protect it (for example with Vercel Deployment Protection).

1. Create a hosted Postgres (Vercel Marketplace: Neon/Supabase). Run `npm run db:migrate` against it, with `DATABASE_URL` set as in the test database steps above. On a database that already has pictures this run exits with code 2. Follow [Duplicate pictures](#duplicate-pictures) for the upgrade. The backfill cannot run against a hosted database until SEC-06 is fixed.
2. Import the repo in Vercel. Set `DATABASE_URL` and `ENCRYPTION_KEY` (use a **new** key for production, marked **Sensitive**). Do not set `OWNER_TOOLS_ENABLED`.
3. Deploy. Vercel limits request bodies to ~4.5MB, which is why uploads are capped at 4MB.

## Troubleshooting

### "Add picture" reloads the page when the app is opened by a network address
- **Symptom:** the app is opened at a home-network address such as `http://192.168.1.25:3000`. "Add picture" reloads the page, the address bar shows `/?file=...&title=...`, and no upload is sent.
- **Cause:** Next 16's dev server refuses its live-reload connection from any address other than `localhost`. The page is then not hydrated (its JavaScript does not start), so the form is sent as a plain page request.
- **Setting:** `next.config.ts` sets `allowedDevOrigins: ["192.168.*.*"]`. It applies to the dev server only, and `npm run build` and `npm start` ignore it. Restart `npm run dev` after you change the file.
- **Other addresses:** an address outside `192.168.*.*` (for example `10.0.0.5`) must be added to `allowedDevOrigins` in `next.config.ts`, then the dev server must be restarted:
  ```ts
  allowedDevOrigins: ["192.168.*.*", "10.0.0.*"],
  ```
  `*` matches one part of the address, so `10.0.0.*` covers every address that starts with `10.0.0.`.
- **Owner session:** `-H 127.0.0.1` makes the dev server reachable only through `localhost` or `127.0.0.1`, so it needs no entry in `allowedDevOrigins`.
- **Harmless warning:** when the app is opened on a plain-HTTP address that is not `localhost`, the browser console may warn that the `Cross-Origin-Opener-Policy` header is ignored. This is expected and does not affect the app.

## AI team
Roles, rules and workflow live in [.claude/](.claude/) and [claude.md](claude.md). Backlog: [docs/backlog.md](docs/backlog.md). Decisions: [docs/adr/](docs/adr/).
