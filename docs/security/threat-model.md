# Threat model - Picture Vault (US-1 to US-5, incl. ADR-0002 SVG pipeline; US-17 / ADR-0004 in section 7, implementation review in 7.6, US-18 re-verification in 7.7)

Owner: security-engineer. Date: 2026-11-20. Method: STRIDE-lite. Findings with IDs (`SEC-xx`) are in `docs/security/findings.md`.

## 1. System overview
- Browser -> Next.js App Router page (`app/page.tsx`, server-rendered list) and Route Handlers (Node runtime):
  - `GET /api/pictures?limit&cursor` - list metadata + decrypted titles, one page at a time (limit 1-100, opaque cursor; ADR-0003).
  - `POST /api/pictures` - multipart upload (`file`, `title`).
  - `DELETE /api/pictures/[id]` - delete any picture.
  - `GET /api/pictures/[id]/image` - decrypt + decode + serve image bytes.
- Service layer `lib/services/pictures.ts`, SVG pipeline `lib/services/svg.ts` (svgo + custom allowlist plugin + Brotli), crypto `lib/crypto/index.ts` (AES-256-GCM), DB `lib/db/*` (`pg` Pool), migrations `scripts/migrate.mjs`.
- Deployment: local Postgres (docker-compose) now; Vercel (Functions, ~4.5MB body limit, no disk) + managed Postgres later.
- **No authentication / no accounts** (out of scope per backlog). Every visitor is effectively the owner of every picture.

## 2. Assets
| Asset | Why it matters |
|---|---|
| A1 Picture bytes (plaintext, in memory only) | User content, possibly private/personal. |
| A2 Titles (plaintext, in memory / in HTML) | May contain personal data. |
| A3 `ENCRYPTION_KEY` | Compromise = all stored data readable; no rotation path yet. |
| A4 `DATABASE_URL` credentials | Full read/write/delete of ciphertext and metadata. |
| A5 Ciphertext rows (`image_enc`, `title_enc`, iv, tag, mime_type, encoding, sizes) | Integrity: tampering must not lead to wrong/malicious content being served. |
| A6 Origin of the app (cookies later, same-origin trust) | Stored XSS via SVG would compromise the origin once auth exists. |
| A7 Availability / cost (Vercel function time, DB storage) | Unauthenticated CPU-heavy uploads = DoS and billing abuse. |

## 3. Trust boundaries and entry points
| # | Entry point | Boundary | Input |
|---|---|---|---|
| E1 | `POST /api/pictures` | Internet -> server | multipart body (file up to body limit, title) |
| E2 | `GET /api/pictures?limit&cursor`, `/` page | Internet -> server | paged; limit 1-100, opaque base64url cursor |
| E3 | `DELETE /api/pictures/[id]` | Internet -> server | UUID |
| E4 | `GET /api/pictures/[id]/image` | Internet -> server, and server -> browser rendering context | UUID; output is rendered by browser (img or top-level navigation) |
| E5 | Server -> Postgres | app -> network -> DB | TLS settings from `DATABASE_URL` + `lib/db/index.ts` |
| E6 | Env vars (`ENCRYPTION_KEY`, `DATABASE_URL`) | Vercel/OS -> process | secrets |
| E7 | `npm run db:migrate` | developer machine -> DB | SQL files |
| E8 | Supply chain (`svgo`, `sax`, `css-tree`, `csso`, `next`, `pg`) | npm -> build | code |

## 4. Abuse cases (STRIDE-lite) and mitigations
| ID | STRIDE | Abuse case | Current mitigation | Gap / finding |
|---|---|---|---|---|
| AC1 | I, T, E | Anyone who can reach the deployed URL lists, views and deletes every picture (no accounts). Encryption at rest does not help: the API decrypts for any caller. | None (accounts out of scope). | SEC-01 (high, blocks public deploy) |
| AC2 | D | Unauthenticated attacker uploads CPU-heavy SVGs (one large `<path>`, many elements) to block the Node event loop / burn Vercel function time. | 2MB SVG cap, 50k element cap. | SEC-02 (high, reproduced: one 2MB path = ~3 min CPU, ~0.8GB RSS; 400KB path = 7.7s; 2MB `<style>` inputs did not finish within 300s) |
| AC3 | D | Flood uploads / storage exhaustion / list endpoint growth; no rate limits, no quotas. | 4MB per file. List is paged (limit at most 100, ADR-0003): paging gap fixed (SEC-14 closed). | SEC-03 (open, high) |
| AC4 | D | Oversized request body (self-hosted `next start`): `req.formData()` buffers the entire body before the 4MB check. | Vercel platform limit (4.5MB) only on Vercel. | SEC-04 |
| AC5 | E, I | Stored XSS via SVG: `<script>`, `on*`, `<foreignObject>`, `javascript:` hrefs, animation of `href`. | Allowlist sanitiser + `removeScripts`; `<img>` rendering (no script); image route sends CSP `sandbox; default-src 'none'`, `nosniff`, `Content-Disposition: attachment` for SVG. | No script bypass found. Tested ~35 adversarial samples (namespaces, case, entities, CDATA, quote breakout, title/desc, prefixed script). |
| AC6 | I | SVG "phones home" (tracking pixel / IP leak) via external CSS/resources when the file is rendered outside the `<img>` sandbox (e.g. the downloaded file opened locally, or a future inline renderer). | `url()` / `@import` blocklist on style text and attributes. | SEC-05 (medium, reproduced bypasses: CSS escapes `\75 rl(`, `@\69mport`, `image-set("...")`), SEC-12 (PIs kept) |
| AC7 | D | SVG that is cheap to store but expensive to render (`<use>` reference fan-out, large filters) freezes viewers' browsers in the gallery. | None. | SEC-13 |
| AC8 | D | XXE / billion laughs. | Raw-text reject of `<!DOCTYPE`/`<!ENTITY` before parsing; svgo rejects SYSTEM entities. | OK (reproduced rejection). |
| AC9 | D | Brotli decompression bomb or tampered row on read. | `maxOutputLength = min(size_bytes, 4MB)`. | OK. |
| AC10 | T | DB-level attacker (or MITM on DB link) swaps/forges ciphertext columns, truncates tags, changes `mime_type` / `encoding`. | GCM tag. | SEC-07 (short tags accepted, reproduced), SEC-08 (no AAD, reproduced swap), SEC-06 (TLS without cert verification) |
| AC11 | I | MITM between Vercel and DB reads credentials / modifies queries. | TLS on non-local URLs. | SEC-06 (`rejectUnauthorized:false`, substring "localhost" check disables TLS) |
| AC12 | S, T | CSRF: cross-site page makes the user's browser upload (multipart is a CORS "simple" request). DELETE needs preflight. | None. Irrelevant today (no auth), required once cookies exist. | SEC-10 |
| AC13 | T | Clickjacking the Delete button in a hidden iframe. | Page `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` (`next.config.ts`). | SEC-09 (reduced, medium): nonce-based `script-src` still missing |
| AC14 | I | Error leakage. | Generic client messages; server errors logged through `lib/log.ts` (allowlist: context, error name, pg code only; never message, `detail`, stack, titles or bytes). svgo errors (which embed SVG source) are swallowed. | OK. SEC-15 closed. |
| AC15 | I | Key compromise / no rotation. | Key from env, `key_version` column. | SEC-11 (`key_version` stored but ignored on decrypt; single key) |
| AC16 | I | Secrets committed (`.env.production`, `.env.development.local` not ignored), or example/compose files ignored by mistake. | `.gitignore` uses `.env*` with `!.env.example`; `docker-compose.yml` is not ignored; compose port bound to `127.0.0.1`. | SEC-16 fixed; compose password is SEC-21 (low, open) |
| AC17 | T | Polyglot / arbitrary file hosting: anything starting with `FF D8 FF` or `GIF89a` is stored and served as an image. | Served with exact MIME, `nosniff`, CSP sandbox. | SEC-17 (low) |
| AC18 | E | Supply chain. | `npm audit --omit=dev`: 0 vulns. Dev: 18 moderate (jest -> glob/minimatch ReDoS, dev-only). `X-Powered-By` removed. | SEC-18 (low, partly fixed) |
| AC19 | T, D | Tampered or crafted `cursor` on `GET /api/pictures` (malformed base64, impossible dates such as Feb 31, oversized input, injected SQL). | zod charset and length check (`[A-Za-z0-9_-]`, max 128); regex on the timestamp; round-trip date check; UUID check; bound SQL parameters (`$1`, `$2`, `$3`). Invalid cursors return 400. | OK. SEC-19 fixed (was 500). |
| AC20 | I | Gallery and API indexed by search engines, exposing user pictures. | Page metadata `noindex, nofollow`; `robots.txt` disallows `/` and `/api/`; `X-Robots-Tag: noindex, nofollow` on `/` and `/api/*`. | OK. Narrow robots rules when a public marketing page exists (ADR-0003). |
| AC21 | I | Decrypted image bytes kept in browser or shared caches after deletion. | `Cache-Control: private, no-store` on the image route (replaces `max-age=3600`). | OK. |
| AC22 | D, I | e2e suite run against the dev database (or any non-test database) deletes all pictures (US-17 owner tests also drop the unique index directly in the DB). | `playwright.config.ts` refuses to run unless the DB name contains `test`; `reuseExistingServer: false` (a server already on port 3100 is no longer reused); owner tests repeat the name check before touching the DB and restore the unique index before `clearAll`. | SEC-20 (low, open, reduced): name check only (no host check, `?host=` not refused, shell `DATABASE_URL` wins over `.env.test`); cleanup deletes every picture on the server it reaches. Fix in US-22. |

## 5. Security requirements derived for the stories
1. **Before any public deployment**: authentication + per-user ownership checks on list/get/delete (or at least a deployment gate such as Vercel Deployment Protection / basic auth). Until then, the app must only run locally or behind protection.
2. SVG processing must be bounded in time (size caps on path data/attributes, run in a worker with a timeout, or reject inputs above a lower threshold) and uploads must be rate limited.
3. Sanitiser must use allowlists for CSS as well (parse CSS with `css-tree`, allow only known properties, and reject any `url`/`image-set`/`image`/`src`/`@import`/`@font-face` after escape decoding), and must drop all non-element nodes except text/CDATA inside `text`/`tspan`/`textPath`/`title`/`desc`/`style`.
4. GCM: fixed 16-byte tag (`authTagLength: 16` + length check), AAD binding `id|field|mime_type|encoding|key_version`.
5. DB TLS: verify certificates (`rejectUnauthorized: true`, provider CA) and parse the hostname, not a substring.
6. Global security headers on all routes (CSP with `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS, `poweredByHeader: false`).
7. Origin check for state-changing requests (needed as soon as cookies/auth are introduced).

## 6. Residual risk accepted for local-only use
Without accounts, AC1/AC3/AC12 are inherent. They are acceptable only while the app runs on a developer machine. They are **not** acceptable on a public Vercel URL.

## 7. US-17 No duplicate pictures (ADR-0004) - design threat model (7.1-7.5) and implementation review (7.6)
Date: 2026-11-20. Reviewed: `docs/backlog.md` (US-17), `docs/adr/0004-duplicate-detection.md`, `db/migrations/004_content_hash.sql`, `005_content_hash_unique.sql`, `docs/api/pictures.md`, `lib/crypto/index.ts`, `lib/services/pictures.ts`, `lib/db/pictures.ts`, `lib/db/index.ts`, `lib/log.ts`, `scripts/migrate.mjs`, `next.config.ts`, `playwright.config.ts`. Reasoned from the design and the current code; nothing was run against a database.

### 7.1 New assets
| Asset | Why it matters |
|---|---|
| A8 `content_hash` (HMAC-SHA256, 32 bytes, per row) | Equality fingerprint. Without the key it cannot be matched to a known file, but it shows **which rows hold the same file** (and, after US-6, which users hold the same file unless the user is bound into the MAC). |
| A9 Fingerprint key `fpKey = HKDF(ENCRYPTION_KEY, "picture-vault/content-hash/v1")` | Whoever holds it can confirm whether any known file is stored, from a DB dump or backup alone. Derived in memory, never stored. |
| A10 Owner session (backfill script + `npm run dev` with `OWNER_TOOLS_ENABLED=1`) | Runs on the owner's machine with the **target** (possibly production) `DATABASE_URL` and `ENCRYPTION_KEY`, and decrypts every picture. |

### 7.2 New entry points
| # | Entry point | Boundary | Input |
|---|---|---|---|
| E9 | `POST /api/pictures` 409 branch | Internet -> server | same as E1; new output: `{error, code, id}` |
| E10 | `GET /api/pictures/{id}` (metadata of one picture) | Internet -> server | UUID |
| E11 | `/owner/duplicates` page (env-gated) | owner browser (or anyone who reaches the dev server) -> server | none |
| E12 | `npm run db:backfill-hashes` | owner machine -> DB | env, `--batch`, `--base-url` |
| E13 | Migration 005 (guarded, in `db/migrations/`, ships in the same change as the code that writes `content_hash`) | developer machine -> DB | SQL; takes `ACCESS EXCLUSIVE` lock with `lock_timeout` 5s / `statement_timeout` 60s |

### 7.3 Abuse cases
| ID | STRIDE | Abuse case | Design mitigation | Gap / finding |
|---|---|---|---|---|
| AC23 | I | Confirmation attack from a DB dump/backup: hash a known file and look it up. | Keyed HMAC; key derived from the app secret, never stored. | OK for a DB-only attacker. Residual: equality between rows is visible; same `ENCRYPTION_KEY` in several environments makes hashes comparable across DBs; a degenerate key would make the MAC unkeyed (SEC-27). |
| AC24 | I | App as an HMAC oracle: someone with ongoing DB read access **and** upload access uploads a candidate file, reads the new row's hash, and compares it with an old backup (file since deleted) or with other users' rows. | None beyond SEC-01 gating today. | Today covered by SEC-01 (that caller can download everything anyway). At US-6: per-user scope + user-bound MAC required (SEC-23). |
| AC25 | I | 409 as an API oracle ("is file X stored?") and the faster 409 path (answered before Brotli/encryption) as a timing oracle. | 409 carries only `id`; validation runs first. | No new exposure without auth (SEC-01: caller can list/download all). At US-6, every lookup, the unique index and the 409 id must be user-scoped, otherwise cross-user oracle + cross-user upload denial (SEC-23). Timing difference reveals nothing beyond the 409 itself once scoped. |
| AC26 | I | Hash leaks into logs: pg error `detail` (23505 "Key (content_hash)=", 23502/23514 "Failing row contains"), Postgres server log, bind-parameter logging on hosted Postgres, `migrate.mjs` unhandled error output, backfill output. | `ON CONFLICT DO NOTHING` (no 23505), 32-byte assertion before the INSERT, `NOT EXISTS` in backfill UPDATE and 23505 counted only, 005 raises `PV017` with counts only, `migrate.mjs` per-file try/catch prints file + SQLSTATE only, `lib/log.ts` drops `detail`. | SEC-26 closed. Residual: provider statement logging logs `$1`; README "Database logging" now covers it (SEC-31 closed). |
| AC27 | I, E | Owner tools expose the target DB: dev server reachable from the LAN, `OWNER_TOOLS_ENABLED` set on a deployed environment, error overlay in dev. | `ownerToolsEnabled()` (`=== "1"`, not production, not Vercel) checked per request in the owner layout and page; noindex/CSP/no-store headers; try/catch + `logError`; not linked. | SEC-24 closed; README documents `-H 127.0.0.1` (SEC-31 closed). Running session: SEC-30 (open, US-20). |
| AC28 | I | Backfill run against the wrong DB / with the production key copied to a laptop / over unverified TLS; DB-sourced strings printed to the terminal. | Target printed (no credentials), `--yes` required, `--env-file`, non-local hosts refused, UUID/type-label allowlist, error text never printed, titles never selected. | SEC-25 closed; SEC-29 closed (`checkDatabaseUrl()`, `--env-file` override, re-verified in US-18). Residual on the owner machine: SEC-32 (low). |
| AC29 | D | 005 applied before the code that writes `content_hash`: NOT NULL makes every upload fail. | 005 ships in the same change as the code; its header says "code first, then 005" and has the rollback snippet. | SEC-22 closed (code and 005 must be committed together); README rollout and rollback text present (SEC-31 closed). |
| AC30 | D | 005 fails on every `db:migrate` until old duplicates are resolved and blocks 006+; its `ACCESS EXCLUSIVE` lock waits behind long readers and queues all gallery traffic. | Distinct SQLSTATE `PV017` with counts only; `migrate.mjs` reports it as deferred, applies later files, final line `US-17 uniqueness rule is NOT on`, exit 2; `SET LOCAL lock_timeout '5s'` / `statement_timeout '60s'`. | SEC-28 closed. |
| AC31 | D | Probe/flood with repeated uploads; HMAC over 4MB per upload; parallel same-file uploads waiting on the index entry. | HMAC ~ms; duplicates skip Brotli/encryption/insert (cheaper than today, and no storage growth); wait lasts one autocommit insert; retry bounded to one. | No new finding. SVG duplicates still pay full sanitising cost (hash is after `sanitizeSvg`), so SEC-02 is unchanged; volume is SEC-03. |
| AC32 | I, E | `GET /api/pictures/{id}` reads another user's title. | Same shape as list item; UUID validation; `no-store`. | Today identical to the list (SEC-01). At US-6 must return 404 for others' ids (SEC-23 / SEC-01). |
| AC33 | T | DB writer copies a hash onto another row or plants random hashes. | GCM on content (not on the hash). | Accepted: without `fpKey` the writer cannot target a specific file; worst case a false 409 pointing at an existing picture of the same owner. Hash is not in AAD (SEC-08 scope). |

### 7.4 Security requirements for US-17 (implementation must meet these)
1. `fingerprint()` rejects a key that is not exactly 32 bytes; `deriveFingerprintKey()` has a fixed known-answer test (HKDF + HMAC vector) so the derivation cannot change silently (SEC-27).
2. Validate before hashing (unchanged 400s); assert `hash.length === 32` and `HASH_KEY_VERSION >= 1` in the service before the INSERT so a bad value never reaches a CHECK violation (SEC-26).
3. Duplicates are a normal result: never logged, never thrown. 409 body has exactly `{error, code, id}`.
4. `scripts/migrate.mjs` per-file try/catch is **required** (not optional): print our own `PV017` message (deferred, exit 2), otherwise only file name + SQLSTATE (SEC-26, SEC-28).
5. 005 lands in the same commit/PR as the code that writes `content_hash`, never earlier (SEC-22); `SET LOCAL lock_timeout` in 005 (SEC-28).
6. Owner page refused when `NODE_ENV === "production"` or `VERCEL` is set, whatever the flag says; flag compared with `=== "1"`; owner session documented with `next dev -H 127.0.0.1`; `/owner/:path*` gets noindex + page CSP + `Cache-Control: private, no-store`; errors caught and logged through `logError` (SEC-24).
7. Backfill: explicit target confirmation, UUID/allowlist filtering of anything printed, `SQLSTATE`-only errors, no hash/key/plaintext/title in output (SEC-25, SEC-26).
8. US-6 acceptance criteria must include: `UNIQUE (user_id, content_hash)`, every hash lookup filtered by `user_id`, `GET /api/pictures/{id}` 404 for others' ids, user-bound MAC with `hash_key_version = 2` and a recompute run (SEC-23).

### 7.5 Residual risk
Until US-6, the 409 and `GET /api/pictures/{id}` add no exposure beyond SEC-01, which already limits the app to local / gated use. Before 005 is applied (phase B), duplicates are refused best-effort only; this is a functional, not a security, gap and must be stated in the README.

### 7.6 Implementation review (workflow step 8, 2026-11-20)
Reviewed the US-17 code (file list and details: `docs/security/findings.md`, "US-17 No duplicate pictures - implementation review"). Every requirement in 7.4 items 1-7 is met in code: key guards and independently computed known-answer vectors (re-computed in Python by the security-engineer), 32-byte assertion before the INSERT, duplicates neither logged nor thrown, 409 body exactly `{error, code, id}`, `migrate.mjs` try/catch with `PV017` deferred / exit 2, 005 in the same change as the code with `SET LOCAL` timeouts (checked on Postgres 16), owner gate in layout and page with headers and generic errors, backfill confirmation and filtered output. The doc parts (127.0.0.1 owner session, rollout/rollback, Postgres logging, one key per environment) were still missing at the time: SEC-31 (closed since, see 7.7). Item 8 (US-6) stays a requirement for US-6.

New abuse cases found in the implementation:
| ID | STRIDE | Abuse case | Mitigation in code | Gap / finding |
|---|---|---|---|---|
| AC34 | S, I | `DATABASE_URL` with a `?host=` query parameter: `pg` connects to that host, while the backfill's local check and `Target:` line use `new URL().hostname` (the host before the query). The script then connects to a remote DB without TLS and shows the wrong target. `--env-file` does not override a `DATABASE_URL` already set in the shell. | Target line, `--yes`. | SEC-29 closed (US-18): `checkDatabaseUrl()` refuses `?host=`-style parameters and several hosts; `--env-file` overrides the shell. Residual: SEC-32. The SEC-06 helper (US-23) must use the same check. |
| AC35 | T, I | While an owner session runs (`next dev` with the target DB and key), a website open in the owner's browser sends CSRF uploads to `127.0.0.1:3000`, or uses DNS rebinding to read decrypted titles and images. | `-H 127.0.0.1` (not yet documented) keeps the LAN out; some browsers ask before public sites reach local addresses. No Host/Origin check. | SEC-30 (low). |
| AC36 | I | Owner page or its RSC payload leaks data when the flag is off, or caches decrypted thumbnails. | Gate runs in the layout before `loading.tsx` streams; no query when off; `no-store` (Next's value replaces the configured `private, no-store`: accepted); image route has its own `private, no-store`. | OK. |
| AC37 | E | Stored title in the duplicate notice used for XSS. | React text nodes and escaped attributes only; e2e test with an `<img onerror>` title. | OK. |
| AC38 | I | Page CSP or `Cache-Control` from `next.config.ts` collides with the image route's own `sandbox` CSP. | Page CSP only on `/` and `/owner/:path*`; `/api/:path*` gets only `X-Robots-Tag`. | OK. |

Residual for US-17 (updated in 7.7): unchanged from 7.5, plus SEC-30 and SEC-32 (owner machine only). Nothing critical or high: security does not block US-17. SEC-01/02/03 still block any public deployment.

### 7.7 US-18 re-verification (2026-11-20)
SEC-29 re-tested against how `pg` 8.23.1 / `pg-connection-string` 2.14.1 really parse URLs (no database contacted): percent-encoded and tab-split parameter names, socket and empty-host forms, IPv6 forms, `PG*` environment variables, `?ssl*` parameters. No accepted URL reaches a remote host, and the env file now wins over the shell: **SEC-29 closed.** README now has the owner-session, key, backfill, rollout, rollback, exit-code and Postgres-logging text: **SEC-31 closed** (two stale lines corrected, see findings). UI wording changes: no security impact. SEC-20 stays open (reduced).

| ID | STRIDE | Abuse case | Mitigation in code | Gap / finding |
|---|---|---|---|---|
| AC39 | S, T | The backfill's `Target:` line differs from what `pg` uses, without leaving the machine: a `socket://` URL (a local socket can be a proxy to a hosted DB), `PGPORT`/`PGDATABASE`/`PGOPTIONS` (for example `search_path`) from the shell or env file, `?sslmode=`/`?sslrootcert=` overriding `ssl: false`. | `checkDatabaseUrl()` keeps the host local; `--yes`. | SEC-32 (low): accept only `postgres(ql):`, refuse every query parameter and an empty database, clear `PG*` variables, `dotenv` `quiet: true`. |

Totals after US-18: 0 critical, 3 high, 8 medium, 9 low open; 12 closed or fixed (see `findings.md`). Nothing blocks US-17 for local use.
