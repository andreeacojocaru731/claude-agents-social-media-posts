# ADR-0004: Duplicate detection - keyed fingerprint (HMAC-SHA256), unique index, guarded rollout

Status: **accepted** (2026-11-20, after the security-engineer threat model and the user's decisions). Story: US-17 (no duplicate pictures). Related: US-4 (encrypted at rest), US-5 (SVG sanitising, ADR-0002), US-6 (per-user, SEC-01), US-7 (delete confirmation), SEC-06 (DB TLS), SEC-11 (key rotation).
Security input: `docs/security/threat-model.md` section 7, `docs/security/findings.md` SEC-22 to SEC-28. Every "required" fix there is part of this design (see "Security requirements mapping" at the end).
Next step: implementation in the main session, then automated-tester and the security-engineer diff review. Nothing in this ADR has been applied to any database. `db/migrations/004_content_hash.sql` is in place; 005 was held back in `db/pending/` during design and now ships in `db/migrations/` together with the code that writes `content_hash` (section 7, SEC-22).

## Context
US-17 asks the app to reject an upload when it is a byte-identical copy of a stored picture. For SVG, two files count as copies when their sanitised output is the same. The title does not count. Constraints:
- Images and titles are encrypted with AES-256-GCM using a random 12-byte IV per row (ADR-0001). The same file gives different ciphertext every time, so stored rows cannot be compared.
- Someone who can read the database must not be able to confirm that a known file is stored (story, "Secrecy").
- The database must enforce uniqueness, so two parallel uploads cannot both succeed.
- Existing rows have no fingerprint and may already contain duplicates. The owner resolves those by hand. Nothing is deleted or merged automatically.
- `scripts/migrate.mjs` runs **every** `db/migrations/*.sql` file (top level only, sorted) on every run, each file as one multi-statement query (one implicit transaction). It has no table that records applied migrations, so every migration must be idempotent. Today a failing file throws, the process exits non-zero with every pg error field printed, and later files are not applied. Section 7 changes that (required).

## Decision

### 1. Fingerprint = HMAC-SHA256 over the served bytes
- `content_hash = HMAC-SHA256(fpKey, P)`, 32 bytes. `P` is **the exact bytes the image route serves for that row**:
  - Raster (JPEG/PNG/WebP/GIF): the uploaded bytes, unchanged. In `addPicture` this is `payload` when it is not SVG.
  - SVG: the output of `sanitizeSvg(bytes)`, **after** sanitising and **before** `compress()` and `encrypt()`. In `lib/services/pictures.ts` `addPicture`, this is `payload` right after the `sanitizeSvg` block, at the line `const servedSize = payload.length;`.
- Checked against the code: `getPictureImage` returns `decode(decrypt(image_enc), encoding, size_bytes)`, which is the same `P` for raster and SVG (Brotli is lossless; raster rows are `raw`). One rule for live uploads and the backfill: **fingerprint = HMAC of the decrypted, decoded payload**. The backfill never re-sanitises.
- Computed before compression and encryption, so a duplicate is answered before Brotli q11 and encryption run.
- Known limit, correct under the story's definition: a sanitiser change (svgo upgrade, SEC-05/SEC-12 fixes) can make the same original SVG sanitise to different bytes, which then does not match a row stored with the older sanitiser. Raster files are not affected.
- From US-6 on, the user id is part of the MAC input (section 8, required).

### 2. Key: derived from `ENCRYPTION_KEY` with HKDF (user decision Q4)
- `fpKey = HKDF-SHA256(ikm = ENCRYPTION_KEY bytes, salt = empty, info = "picture-vault/content-hash/v1", length = 32)`, using `node:crypto` `hkdfSync`. The distinct `info` label separates it from the AES key; the AES key is never used as an HMAC key. Empty salt is fine because the input key is 32 uniformly random bytes (security-engineer confirmed).
- No separate fingerprint secret, no new env var, no new dependency. The derived key is never stored, logged or returned; it is derived in memory per call (microseconds).
- **Key guards (SEC-27, required):** `deriveFingerprintKey()` throws unless the master key is exactly 32 bytes; `fingerprint()` throws unless `fpKey` is exactly 32 bytes. An empty or wrong-length buffer would silently turn the keyed hash into one anyone can compute. Error messages say only "invalid key length", never key material.
- **Known-answer test (SEC-27, required):** a Jest test pins `deriveFingerprintKey(K_TEST)` and `fingerprint(P_TEST, fpKey)` to fixed hex vectors. `K_TEST` is a fixed, obviously-fake test key (for example bytes `0x00..0x1f`), never a real key. The expected vectors must be computed **independently** of `lib/crypto/fingerprint.ts` (for example with `openssl kdf`/`openssl mac` or Python `hmac`/`hashlib`, recorded in the test with the command used), so the test catches any change of label, salt, length or encoding.
- **`hash_key_version SMALLINT`** is stored next to `content_hash`. It is separate from `key_version` (which describes the row's **ciphertext**). It records **which `ENCRYPTION_KEY` version and which fingerprint scheme** produced the hash. It only increases. The mapping lives as a comment table next to `HASH_KEY_VERSION` in `lib/crypto/fingerprint.ts` and in this ADR:

  | `hash_key_version` | `ENCRYPTION_KEY` version | Input | HKDF info |
  |---|---|---|---|
  | 1 | 1 | `P` | `picture-vault/content-hash/v1` |
  | 2 (US-6) | 1 | `user_id (16 bytes) \|\| P` | `picture-vault/content-hash/v1` |
  | next (SEC-11 rotation) | new version | as the current scheme | unchanged unless the rotation ADR says otherwise |

- **Key rotation (Q4):** any `ENCRYPTION_KEY` rotation (SEC-11, a later ADR) must recompute every fingerprint in the same maintenance pass that re-encrypts the rows, and bump `hash_key_version`. Fingerprints made with different keys never match, so mixed versions miss duplicates. The backfill script (section 10) can do the recompute: it selects every row whose `hash_key_version` differs from the code's `HASH_KEY_VERSION`.
- **One `ENCRYPTION_KEY` per environment (Q4, SEC-27):** dev, test, preview and production each have their own key (Vercel: mark it Sensitive). The same key in two environments would make their hashes comparable, so a less protected environment would become a hashing oracle for production. This goes into the deployment docs (section 11).

### 3. Module placement (layering rules)
- **`lib/crypto/fingerprint.ts`** (new, `import "server-only"`). Pure cryptography, standalone: imports only `node:crypto` and `server-only`. No `@/` alias imports, no `lib/db` or `lib/services`. Exports:
  ```ts
  export const HASH_KEY_VERSION = 1; // see the mapping table in ADR-0004 section 2
  export function deriveFingerprintKey(masterKey: Buffer): Buffer; // throws unless masterKey.length === 32; HKDF as above, 32 bytes
  export function fingerprint(payload: Buffer, fpKey: Buffer): Buffer; // throws unless fpKey.length === 32; 32-byte HMAC-SHA256
  ```
  The service passes `deriveFingerprintKey(loadKey())`. `lib/crypto/index.ts` does not change. The US-6 signature is in section 8.
- Why "no aliases and no extensionless relative imports": the backfill script imports `lib/crypto/index.ts` and `lib/crypto/fingerprint.ts` directly with Node's built-in TypeScript type stripping. Verified 2026-11-20 on Node 24.14 with a scratch probe (random key, no database): with `--conditions=react-server` the import and a roundtrip work; without it `server-only` throws, as intended. So the script reuses the real crypto code.
- `lib/db/pictures.ts`: new parameterised functions `findPictureIdByHash(hash)`, `insertPictureIfNew(row)` (replaces `insertPicture`), `getPictureMeta(id)` and `listDuplicateGroups(limit)`.
- `lib/services/pictures.ts`: `addPicture` returns `{ kind: "created"; id } | { kind: "duplicate"; id }`. A duplicate is a normal result: never thrown, never logged. **Before the INSERT the service asserts `hash.length === 32` and `Number.isInteger(HASH_KEY_VERSION) && HASH_KEY_VERSION >= 1` (SEC-26, required)**, so a bad value never reaches the CHECK constraint, whose violation would log `Failing row contains (...)` on the DB server. A failed assertion throws a plain `Error("fingerprint invariant")` (500, logged by name only).
- `lib/services/owner-tools.ts` (new, `server-only`): `ownerToolsEnabled(env = process.env): boolean` (section 10) and `listDuplicateGroups()`.
- `app/api/pictures/route.ts` maps `duplicate` to 409; `app/api/pictures/[id]/route.ts` gets `GET`. Both stay thin.

### 4. Schema
- `content_hash BYTEA` (exactly 32 bytes) and `hash_key_version SMALLINT`. Bytea over hex text: half the size, no case/format variants, compares directly.
- CHECK `pictures_content_hash_chk`: both NULL, or `octet_length(content_hash) = 32 AND hash_key_version >= 1`.
- Transition: non-unique `pictures_content_hash_idx` serves the lookup. Final state (005): `UNIQUE INDEX pictures_content_hash_key (content_hash)`, both columns `NOT NULL`, non-unique index dropped. A unique **index**, not a constraint, so it can be created inside an idempotent guarded block. `ON CONFLICT` without a target works with either.
- US-6 replaces it with `pictures_user_content_hash_key (user_id, content_hash)` (section 8). 005 already treats that index as "rule on" and returns early, so a re-run after US-6 never re-creates the global index.

### 5. Write path and concurrency
```
P    = raster ? bytes : sanitizeSvg(bytes)         // existing validation unchanged, runs first
hash = fingerprint(P, deriveFingerprintKey(loadKey()))
id0  = findPictureIdByHash(hash)                   // fast path; the only check during the transition
if id0 -> { duplicate, id0 }
compress (SVG) -> encrypt title + payload
assert hash.length === 32 && HASH_KEY_VERSION >= 1 // SEC-26
id   = INSERT ... (.., content_hash, hash_key_version) VALUES (..) ON CONFLICT DO NOTHING RETURNING id
if id -> { created, id }
id1  = findPictureIdByHash(hash)                   // the row that won the race
if id1 -> { duplicate, id1 }
retry the INSERT once (the conflicting row was deleted in between); if it still returns nothing -> throw (500)
```
- `findPictureIdByHash`: `SELECT id FROM pictures WHERE content_hash = $1 ORDER BY created_at, id LIMIT 1`. During the transition it returns the oldest of old duplicates.
- `ON CONFLICT DO NOTHING` has **no conflict target** on purpose: a targeted `ON CONFLICT (content_hash)` fails with 42P10 while no unique index exists, and the same code runs before and after 005. A primary-key collision (random UUID) also falls through to the lookup and the retry.
- Why `ON CONFLICT` rather than catching 23505: a unique violation is logged by the Postgres server with `DETAIL: Key (content_hash)=(\x...)`. `DO NOTHING` raises no error, so the hash never reaches a log. (The backlog's test line "service maps a unique-violation to the duplicate result" is met by the conflict path above, not by catching 23505.)
- Parallel uploads after the index exists (READ COMMITTED): the second insert waits on the index entry, then does nothing; the follow-up lookup sees the committed winner and returns 409. If the first rolled back, the second goes through. Exactly one row, one 201, one 409, no 500.
- Delete then re-upload: deletes are hard deletes, so the next upload is stored. If soft delete is ever added, the index must become partial (`WHERE deleted_at IS NULL`).
- Vercel: all in memory; HMAC over at most 4MB takes a few ms; `runtime = "nodejs"` already set.
- No artificial delay on the duplicate path (security-engineer: timing reveals nothing beyond the 409 itself).

### 6. What is enforced when (stated plainly)
| Phase | DB state | Behaviour |
|---|---|---|
| A. 004 applied, old code still running | columns exist, all NULL | **Nothing is enforced.** |
| B. New code deployed, 005 deferred (old rows not yet fingerprinted or duplicates still present) | non-unique index, mix of NULL and filled | **Best effort only. NOT guaranteed.** The fast-path lookup rejects uploads matching rows that already have a hash. It misses rows still NULL, and two truly parallel uploads can both be stored; the backfill reports such pairs. |
| C. 005 applied | unique index + NOT NULL | **The rule is on.** |

README and release notes must say "the rule is not on until 005 is applied" (and `db:migrate`'s last line says so while it is deferred, section 7).

### 7. Rollout and migrations (SEC-22, SEC-26, SEC-28; user decision Q3)

**Where 005 lives.** `db/pending/005_content_hash_unique.sql` until the US-17 code is written. `migrate.mjs` reads only the top level of `db/migrations/`, so a file in `db/pending/` is never applied. The implementation PR **moves it to `db/migrations/` in the same commit** as the code that writes `content_hash`/`hash_key_version`. Reason (SEC-22): on an empty database (fresh docker volume, e2e test DB, new hosted DB) 005 passes its guard at once and makes both columns NOT NULL; with code that does not write them, every upload would fail with 23502. 004 alone is safe to apply early (additive, nullable).

**Order** (owner-facing steps go into the README and release notes, written by the technical-writer):
1. Deploy the US-17 code (it writes `content_hash` and `hash_key_version` on every insert). **Code first, then 005, in every environment, fresh ones included.**
2. `npm run db:migrate`. 004 is applied (or is already there). On an empty database 005 applies and the rule is on. On a database with pictures, 005 is **deferred**: the run prints `deferred 005_content_hash_unique.sql: US-17 uniqueness rule NOT applied: N picture(s) without fingerprint, M duplicate group(s). ...`, applies every later file, and ends with the line `US-17 uniqueness rule is NOT on` and exit code 2.
3. `npm run db:backfill-hashes -- --yes` fills old rows and prints the owner report (section 10).
4. The owner reviews each group on `/owner/duplicates` and deletes the copies they don't want (section 10). Then runs the backfill again until it says "No duplicates left".
5. `npm run db:migrate` again: 005 creates the unique index, sets NOT NULL, drops the non-unique index, and the run exits 0. The rule is on. Record the owner decision step in `docs/backlog.md` (US-17 note, PO).

**005 is a guarded migration (Q3), not a manual-only step.** A manual-only file would never reach fresh environments, which would then run without the rule. The guard (as written in the file):
- `SET LOCAL lock_timeout = '5s'` and `SET LOCAL statement_timeout = '60s'` at the top (SEC-28). They are top-level statements of the multi-statement query that `migrate.mjs` sends, which PostgreSQL 10+ runs as one implicit transaction, so `SET LOCAL` applies to the following `DO` block and is discarded afterwards. A lock wait over 5s fails with 55P03 instead of queueing all gallery traffic behind the `ACCESS EXCLUSIVE` request; the owner re-runs later. (Setting `statement_timeout` inside the `DO` block would not work: it is armed when a top-level statement starts.)
- returns early if `pictures_content_hash_key` **or** `pictures_user_content_hash_key` (US-6) exists, so re-runs are no-ops;
- takes `LOCK TABLE pictures IN ACCESS EXCLUSIVE MODE` before checking, so no insert slips in between the check and the index build;
- if any row has a NULL hash or any hash appears more than once, raises the distinct SQLSTATE **`PV017`** with **counts only** (never hashes or ids) before changing anything; the implicit transaction rolls back and the connection stays usable;
- otherwise creates the unique index, sets both columns NOT NULL and drops `pictures_content_hash_idx`.
- 004 creates the non-unique index only while `pictures_content_hash_key` does not exist, so re-running 004 after 005 does not bring it back. (US-6 must extend that condition to the per-user index, section 8.)

**Rule for later migrations:** no migration after 005 may depend on 005 having been applied (its unique index, NOT NULL, or the absence of `pictures_content_hash_idx`), because 005 can stay deferred on an existing database. Reviewers check this for 006+.

**Rollback (documented in the 005 header and the README).** Run before rolling the code back past US-17:
```sql
ALTER TABLE pictures ALTER COLUMN content_hash DROP NOT NULL, ALTER COLUMN hash_key_version DROP NOT NULL;
DROP INDEX IF EXISTS pictures_content_hash_key;
```
Then `npm run db:migrate` re-creates the non-unique index from 004. Uniqueness is off after a rollback. The rollback commit moves 005 back to `db/pending/`, otherwise the next `db:migrate` on a clean database switches the rule on again.

**`scripts/migrate.mjs` changes (required, part of the US-17 PR; SEC-26, SEC-28, Q3).** Behaviour contract:
- Wrap each file in `try/catch`.
- Success: print `applied <file>` (unchanged).
- `err.code === "PV017"`: print `deferred <file>: <err.message>` (our own message, counts only), remember "deferred", **continue with the next file**.
- Any other error: print only `failed <file> (SQLSTATE <err.code>)`, or `(<err.name>)` when there is no code. Never print `message`, `detail`, `hint`, `where`, the query or the stack (a 23505/23502 `detail` can contain hash or row values). For 55P03/57014 add `- the table was busy; run npm run db:migrate again when traffic is low`. Set `process.exitCode = 1` and stop (later files may depend on the failed one).
- Connection errors: same rule, `failed to connect (SQLSTATE or error name)`, exit 1. Never print `DATABASE_URL`.
- Always `await client.end()` in `finally`.
- End of run: if any file failed, exit 1. Else if anything was deferred, the **final line** is exactly `US-17 uniqueness rule is NOT on` and the exit code is **2**. Else exit 0.
- Only `PV017` is treated as deferred. A future guarded migration would need its own code and an ADR.
- `migrate.mjs` also has the SEC-06 TLS problem; the shared TLS helper (section 10) should be used here too, but that is SEC-06's fix, not a US-17 requirement.

### 8. Per-user shape (REQUIRED when US-6 ships; SEC-23)
These are acceptance criteria for US-6, not recommendations. The US-6 ADR details the migration; this ADR fixes the rules:
- **Uniqueness per user:** `UNIQUE INDEX pictures_user_content_hash_key (user_id, content_hash)` replaces `pictures_content_hash_key`. Created by a guarded migration in the style of 005 (own distinct SQLSTATE, counts only, lock and statement timeouts). The 004 condition for the non-unique index is extended to "neither unique index exists" in the same change.
- **User-scoped lookups:** every hash lookup is `WHERE user_id = $1 AND content_hash = $2`, so a 409 only ever carries the caller's own id. Two users who upload the same file both get a stored picture.
- **404 for other users' ids:** `GET /api/pictures/{id}`, `GET /api/pictures/{id}/image` and `DELETE /api/pictures/{id}` return 404 for another user's id, exactly as for an id that does not exist.
- **User bound into the MAC:** `content_hash = HMAC(fpKey, user_id (16 raw UUID bytes) || P)` with `hash_key_version = 2`. The fixed-length prefix keeps the input unambiguous. This stops a DB reader from seeing which users share a file and stops the app being used as a cross-user hashing oracle. Signature: `fingerprintForUser(userId: Buffer /* 16 bytes, throws otherwise */, payload: Buffer, fpKey: Buffer): Buffer`; `HASH_KEY_VERSION = 2`.
- **Recompute before switching:** run the backfill/recompute (it selects `hash_key_version <> HASH_KEY_VERSION`) until every row is version 2 **before** the per-user unique index is created and before the global index is dropped. During the recompute window duplicate detection is best effort (v1 and v2 hashes never match); the US-6 ADR chooses between a short maintenance window and accepting that window.
- **Owner view:** `listDuplicateGroups` groups by `(user_id, content_hash)`; the US-6 ADR decides who may see which groups, and the security-engineer reviews the page again.
- Ownership of rows that predate US-6 is decided in the US-6 ADR.

### 9. API (details in `docs/api/pictures.md`)
- `POST /api/pictures` 409: body is **exactly** `{ "error": "This picture is already in your gallery.", "code": "duplicate", "id": "<uuid>" }`. No title, hash, size, type or date. Every other response is unchanged.
- New `GET /api/pictures/{id}` returns the metadata DTO (same shape as a list item). Used for the stored title in the different-title message and to open the viewer for a picture not on a loaded page.
- UI (ui-designer and implementation): move the viewer dialog out of `PictureCard` into a reusable client `PictureViewer({ picture, onClose })`, used by `PictureCard` and by the duplicate notice in `UploadForm`. "Show it" opens `PictureViewer` as a fixed overlay with the DTO from `GET /api/pictures/{id}`; no navigation, no URL change, scroll position kept; on close focus returns to "Show it". `UploadForm` handles 409 **before** its generic `body.error` display.
- **Message rule (user decision Q1):**
  - After a 409, the page fetches `GET /api/pictures/{id}`.
  - Different-title wording ("You already have this picture, saved as “A”. Nothing was changed.") **whenever the stored title is non-empty and differs from the submitted title**. Comparison: stored title vs. the submitted title trimmed (the server stores titles trimmed, `titleSchema` uses `.trim()`), exact string comparison otherwise (case-sensitive, no normalisation). An untitled upload of a file stored as "A" therefore gets the "saved as “A”" message.
  - Otherwise (stored title empty, or equal): same/no-title wording ("You already have this picture in your gallery. Nothing was added.").
  - The stored title is rendered as **plain text** (React text node; never `dangerouslySetInnerHTML`, never inside an attribute that is interpreted). Long titles may be visually truncated by CSS; the full text stays in the DOM.
  - The page **never** displays the API `error` text for a 409, and the 409 body never changes for this purpose.
  - Metadata fetch fails (500/network): fall back to the same/no-title wording, "Show it" still shown. Fetch returns 404 (deleted meanwhile): clear the notice and show a generic message (wording by ui-designer/PO).

### 10. Backfill and owner view

#### 10.1 Backfill script (`scripts/backfill-content-hash.mjs`, npm script `db:backfill-hashes`)
npm script (the **only** place the condition flag appears; never in `NODE_OPTIONS`, `.env*`, or the `dev`/`build`/`start` scripts, SEC-25):
```json
"db:backfill-hashes": "node --conditions=react-server --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/backfill-content-hash.mjs"
```
Usage: `npm run db:backfill-hashes -- --yes [--env-file <path>] [--batch 20] [--base-url http://127.0.0.1:3000]`. Requires Node >= 22.18 (type stripping on by default); Node 24.14 verified. Runs on the owner's machine only, never on Vercel.

Startup (SEC-25, required):
1. **Env loading:** with `--env-file <path>`, load **only** that file (no `.env.local`/`.env`). Without it, load `.env.local` then `.env` like `migrate.mjs`. Print which file name(s) were loaded (names only).
2. **Target confirmation:** parse `DATABASE_URL` with `new URL()` and print `Target: <hostname>:<port>/<database>`. Never print user, password or query string. Without `--yes`, print `Re-run with --yes to read and update this database.` and exit 1 before any query.
3. **TLS precondition (SEC-06):** if the hostname is not exactly `localhost`, `127.0.0.1` or `::1`, the script uses the shared TLS helper from the SEC-06 fix (`rejectUnauthorized: true`, exact-hostname local check). **Until SEC-06 is fixed the script refuses non-local targets** (`Hosted databases need the SEC-06 TLS fix first.`, exit 1). The helper must be a plain `.mjs` module without `server-only` or `@/` imports so both scripts and `lib/db/index.ts` can use it.
4. **`--base-url`:** parsed with `new URL()`; must be `http:` or `https:` with no username/password; only `origin` is used in links. Anything else: exit 1. Default `http://127.0.0.1:3000`.
5. `--batch`: integer 1-100, default 20.
6. Preflight: `content_hash` column exists, otherwise exit 1 with `Run npm run db:migrate first`. Check whether `pictures_content_hash_key` exists.

Fill:
- Keyset over `id`: `SELECT id, image_enc, image_iv, image_tag, encoding, size_bytes FROM pictures WHERE (content_hash IS NULL OR hash_key_version <> $1) AND id > $2 ORDER BY id LIMIT $3`. Title columns are **never selected**.
- Per row: `P = decode(decrypt(...), encoding, size_bytes)`. The script's `decode` **accepts only `raw` and `br`** (anything else counts as "could not be read") and keeps `brotliDecompressSync(buf, { maxOutputLength: Math.min(size_bytes, 4MB) })`. It cannot import `lib/services/svg.ts` (alias + svgo), so it lives in a small plain module (for example `scripts/lib/decode.mjs`), and **a Jest test proves it matches `lib/services/svg.ts` `decode`** for raw, br, an unknown encoding (both throw) and an output larger than the cap (both throw).
- `hash = fingerprint(P, fpKey)`, asserted 32 bytes, then `UPDATE pictures SET content_hash=$1, hash_key_version=$2 WHERE id=$3 AND (content_hash IS NULL OR hash_key_version <> $2) AND NOT EXISTS (SELECT 1 FROM pictures WHERE content_hash=$1 AND id<>$3 AND $4)` (`$4` = unique index exists). Each update commits on its own, so an interrupted run resumes.
- **23505 (SEC-26):** the `NOT EXISTS` is check-then-write, so a parallel upload can still win. The script catches 23505, counts the row as "skipped, changed during the run", prints nothing else about it and carries on. Final output: `N picture(s) changed during the run; run this script again.` (exit 2).
- Decrypt/decode failures (GCM auth, tampered row, unknown encoding, over the cap) are counted and listed by id as "could not be read"; their error message is never printed. These rows stay NULL, so 005 stays deferred until the owner deletes or investigates them.
- A second run selects 0 rows and changes nothing. Never touches `image_*`, `title_*`, `key_version` or `created_at`.

Report:
- `SELECT array_agg(id ORDER BY created_at, id) AS ids, array_agg(mime_type ORDER BY created_at, id) AS types, array_agg(created_at ORDER BY created_at, id) AS dates, count(*) FROM pictures WHERE content_hash IS NOT NULL GROUP BY content_hash HAVING count(*) > 1 ORDER BY min(created_at)`. The hash is grouped by, never selected.
- Output per group: `Group 3 (2 pictures, same file):`, then per picture: id, date added (UTC ISO), type label, `<base-url origin>/api/pictures/<id>/image`.
- **Printed values are filtered (SEC-25):** ids are printed only if they match the UUID regex (otherwise `<invalid id>`); the type is an allowlisted label mapped from `mime_type` (`image/jpeg`->`JPEG`, `image/png`->`PNG`, `image/webp`->`WebP`, `image/gif`->`GIF`, `image/svg+xml`->`SVG`, anything else -> `other`), never echoed raw; dates are formatted from the `Date` object. No titles, hashes, sizes, keys or DB error text.
- If there are groups: `Review and delete copies at <base-url origin>/owner/duplicates (see README, "Duplicate pictures" > "Upgrade order").`

Final status (last lines, exit code):
- Unreadable rows or rows still NULL: `N picture(s) could not be fingerprinted (listed above). The rule is NOT on yet.` (exit 2)
- Rows skipped by 23505: as above (exit 2).
- Groups > 0: `N group(s) still need your decision; the rule is NOT on yet. Delete the copies you don't want, then run this script again.` (exit 2)
- Clean, no index yet: `No duplicates left. You can now apply the uniqueness migration: npm run db:migrate. The rule is on once it prints "applied 005_content_hash_unique.sql".` (exit 0)
- Clean, index present: `The uniqueness rule is ON.` (exit 0)
- Any other failure: `Backfill failed (<SQLSTATE or error name>).` (exit 1). Message, detail and stack are never printed.

Never logged: keys, the derived key, hashes, plaintext, titles, image bytes, pg `detail`, `DATABASE_URL` credentials.
Memory and time: up to about 3 x 4MB per row plus `pg` buffers; `--batch 20` caps peak memory at about 250MB. Run time is mostly downloading every `image_enc` once (for example 1,000 x 2MB = 2GB against hosted Postgres). Run when traffic is low.

#### 10.2 Owner view `/owner/duplicates` (user decision Q2; SEC-24)
The story asks that the owner can look at each group side by side; a script listing cannot do that (SVG links download because of `Content-Disposition: attachment`, ADR-0002). So there is a page.

Gate (required, checked **at request time**):
```ts
// lib/services/owner-tools.ts
export function ownerToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OWNER_TOOLS_ENABLED === "1" && env.NODE_ENV !== "production" && !env.VERCEL;
}
```
- `app/owner/duplicates/page.tsx` is a Server Component. It first calls `await connection()` (from `next/server`) so it is always rendered per request, then `if (!ownerToolsEnabled()) notFound();` before any data access. (`export const dynamic = "force-dynamic"` as well, unless `cacheComponents` is enabled, where segment config is not allowed.) Any value other than the exact string `"1"` keeps it off. `next build && next start` and every Vercel deployment always get 404, whatever the flag says.
- Owner session is documented as: `OWNER_TOOLS_ENABLED=1 npm run dev -- -H 127.0.0.1` with the target DB's env (README; the technical-writer gives the Windows PowerShell form too). `next dev` listens on all interfaces by default; `-H 127.0.0.1` keeps the decrypting dev server off the LAN. The README also says: remove the production key from disk after the session, never keep it in `.env.local`.
- `export const metadata = { robots: { index: false, follow: false } }`. Not linked from the gallery, not in any sitemap or `llms.txt`.
- `next.config.ts`: add `{ source: "/owner/:path*", headers: [...noindex, ...pageCsp, { key: "Cache-Control", value: "private, no-store" }] }`. `robots.ts` already disallows `/`.
- Data: the page calls `listDuplicateGroups()` (LIMIT 100 groups; ids, dates and types only, **no titles**), wrapped in `try/catch`; on error `logError("owner/duplicates", e)` and render a generic "Could not load the duplicate groups." Errors never reach the dev overlay.
- Rendering: each group is a row of `<img src="/api/pictures/{id}/image">` (through the existing decrypting route; `<img>` renders SVG safely), with id, date and type label under each image. `alt` = "Picture added <date>, <type>" (no title available). Empty state: "No duplicate groups. You can run npm run db:migrate to switch the rule on." Loading state: server-rendered, so none beyond the browser's.
- **Delete (Q2):** one Delete button per picture, using the **existing US-7 confirmation** and `DELETE /api/pictures/{id}`. Implementation extracts the confirmation dialog from `PictureCard` into a reusable client `DeleteConfirm` component (same focus trap, Escape/click-outside cancel, 44px buttons, focus returns to the Delete button) used by both `PictureCard` and the owner page. The owner page is a small client island (`DuplicateGroup`) inside the Server Component. Because titles are not loaded on this page, the question uses the US-7 fallback wording with the date and type instead of the title (exact wording: ui-designer).
  - No bulk delete, no merge, no "keep this one".
  - After a successful delete (204, or 404 = already gone) the tile is removed from client state; the group stays visible with its remaining count until the page is reloaded. A group with one picture left is marked "Resolved: one picture left".
  - **Last picture warning:** if the owner presses Delete on the only remaining picture of a group, the confirmation adds a warning that this is the last copy and the picture will be gone completely (wording: ui-designer). The page does not block it; it is the normal delete.
  - Errors: generic "Could not delete the picture. Please try again." as in `PictureCard`.
- Until US-6 the page shows nothing a visitor cannot already see in the gallery except which ids share content; the gate keeps it off every deployment. With US-6 it is reviewed again (section 8).

### 11. Deployment and operations docs (technical-writer; SEC-26, SEC-27)
- **One distinct `ENCRYPTION_KEY` per environment** (dev, test, preview, production; Vercel: Sensitive). Never copy production's key into another environment. How to generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` (document the command, never a value).
- **Postgres logging**, where the provider allows it: `log_statement = none`, `log_parameter_max_length = 0`, `log_parameter_max_length_on_error = 0`, and no `log_min_duration_statement` sampling with parameters. Reason: bind parameters (the hash in the lookup and INSERT) are otherwise logged in full.
- Release notes: rollout order of section 7, the rollback snippet, "the rule is not on until 005 is applied", the meaning of exit code 2 and `US-17 uniqueness rule is NOT on`.
- Owner session: section 10 (127.0.0.1 binding, `--yes`, `--env-file`, remove the production key afterwards).

## Open questions resolved (user decisions, 2026-11-20)
- **Q1 Different-title message.** Shown whenever the stored title is non-empty and differs from the submitted title. Title fetched via `GET /api/pictures/{id}` and rendered as plain text. The 409 body stays exactly `{error, code, id}`; the page never displays the API `error` text. (Section 9.)
- **Q2 Owner page actions.** `/owner/duplicates` has a Delete button per picture using the existing US-7 confirmation and `DELETE /api/pictures/{id}`. No bulk delete, merge or keep-this-one. Gated per SEC-24. Warning before deleting the last remaining picture of a group. (Section 10.2.)
- **Q3 005 as a migration.** Kept as a guarded migration so fresh environments get the rule. `migrate.mjs` treats only the distinct guard code `PV017` as deferred: continues with later files, exits 2, final line `US-17 uniqueness rule is NOT on`. Later migrations must not depend on 005. `migrate.mjs` gets the try/catch that never prints pg `detail`. 005 stays in `db/pending/` until it ships with the code. (Section 7.)
- **Q4 Fingerprint key.** HKDF from `ENCRYPTION_KEY` with the distinct label, no separate key. Recompute hashes during any key rotation; `hash_key_version` records which key version (and scheme) produced each hash. One `ENCRYPTION_KEY` per environment. (Section 2.)

## Alternatives considered
- **Plain SHA-256 of the bytes: rejected.** Anyone with database access can hash a known file and look it up (confirmation attack).
- **Compare ciphertext: impossible.** Random IV per row (ADR-0001); a deterministic IV would break GCM.
- **Decrypt and compare everything on each upload: rejected.** O(n) decryptions per upload, does not fit Vercel limits, still racy.
- **App-level check-then-insert only: rejected as the guarantee.** Only a unique index makes the database the arbiter; the check is the fast path and the phase-B best effort.
- **Separate `CONTENT_HASH_KEY` env var: rejected (Q4).** One more secret per environment for little gain: compromise of `ENCRYPTION_KEY` already exposes all content, and rotation re-encrypts every row anyway, so the HMAC recompute is cheap in the same pass. Revisit only if the SEC-11 key-ring design needs fingerprints that outlive a content key.
- **Hash stored as hex text: rejected.** Twice the size, case/format pitfalls.
- **Catching 23505 instead of `ON CONFLICT DO NOTHING` (upload path): rejected.** The server logs the key value (the hash). (The backfill does catch 23505, but only for the rare race left after its `NOT EXISTS`.)
- **005 as a manual-only file: rejected (Q3).** Fresh environments would never get the rule.
- **005 failing with P0001 and blocking every later migration: rejected (SEC-28).** It would hold back unrelated (possibly security) migrations until the owner finishes resolving duplicates.
- **Script-only owner report: rejected** for side-by-side viewing and SVG. The script still prints the report as the primary record.
- **"Keep this one" / merge / bulk delete on the owner page: rejected (Q2, story out of scope).**

## Consequences
+ Duplicates are refused by the database once 005 is applied. Parallel uploads are safe. Delete and re-upload works.
+ A database reader cannot confirm a known file without `ENCRYPTION_KEY`. The fingerprint key is cryptographically separate from the AES key and guarded against degenerate keys.
+ No new dependency and no new secret. The backfill reuses the real crypto module.
+ A duplicate upload is answered before Brotli and encryption run.
+ A deferred 005 no longer blocks later migrations, and the run still ends loudly (exit 2, explicit last line).
- **The rule is not on until 005 is applied.** Phase B only catches most duplicates. Docs must say so plainly.
- `db:migrate` exits 2 on databases with unresolved rows; CI or scripts that treat any non-zero exit as failure will flag it until the owner resolves them (fresh CI databases are unaffected).
- 005 can fail fast with 55P03/57014 on a busy database and must then be re-run.
- `ENCRYPTION_KEY` rotation (SEC-11) must also recompute every fingerprint. US-6 needs a recompute (`hash_key_version = 2`) and its own guarded index migration.
- A sanitiser change can stop an old SVG from matching a fresh upload of the same original file.
- The 409 tells any caller that a file is stored. Without authentication (SEC-01) that adds nothing; with US-6 it is limited to the caller's own pictures (section 8, required).
- One more owner-only page (env-, NODE_ENV- and VERCEL-gated) that the security-engineer reviews in the diff.
- `addPicture`'s return type changes, which affects the route and tests. `PictureCard` is split into `PictureViewer` and `DeleteConfirm`.
- The backfill cannot target a hosted DB until SEC-06 is fixed.

## Security requirements mapping
| Finding | Where in this ADR |
|---|---|
| SEC-22 | Section 7: 005 in `db/pending/` until it ships with the code; code first, then 005; rollback snippet |
| SEC-23 | Section 8: all per-user parts required for US-6 |
| SEC-24 | Section 10.2: gate, 127.0.0.1, headers, robots metadata, try/catch + `logError` |
| SEC-25 | Section 10.1: target print + `--yes`, `--env-file`, filtered output, `--base-url` check, SEC-06 precondition, flag only in npm script, decode allowlist + parity test |
| SEC-26 | Sections 3/5 (32-byte assertion), 7 (`migrate.mjs` try/catch), 10.1 (23505 count only), 11 (Postgres logging) |
| SEC-27 | Section 2: key-length guards, independent known-answer test, one key per environment |
| SEC-28 | Section 7: `lock_timeout`/`statement_timeout`, `PV017` deferred, later files continue, exit 2 |

## Test cases (automated-tester, from US-17 and the findings)
Jest:
- `fingerprint`: stable for same bytes and key; differs for different bytes; differs for a different master key; not equal to `sha256(P)`; `deriveFingerprintKey(k)` differs from `k`; 32-byte output.
- Key guards: `deriveFingerprintKey` and `fingerprint` throw for keys of length 0, 16, 31, 33 and 64; known-answer vectors (computed independently) match.
- `lib/crypto/fingerprint.ts` imports only `node:crypto` and `server-only` (static check).
- SVG variants that differ only in stripped content give the same fingerprint through the service; differing sanitised output gives different fingerprints; backfill fingerprint (decrypt + decode) equals the upload-time fingerprint.
- Service: lookup hit -> `duplicate`, no insert; insert returns nothing and lookup hits -> `duplicate`; insert returns nothing and lookup misses -> one retry, then error; a hash that is not 32 bytes never reaches the INSERT.
- 409 body is exactly `{error, code, id}`. Spy on `console.*` during duplicate, race and failure paths: no 64-hex-character string, no key material.
- Backfill decode parity with `lib/services/svg.ts` `decode` (raw, br, unknown encoding, over cap).
- Backfill against the test DB: refuses without `--yes`; prints host/database but no credentials; rejects a non-http(s) `--base-url`; fills NULLs; reports groups (UUIDs and allowlisted type labels only, a planted control character in `mime_type` prints as `other`); deletes nothing; a second run changes nothing; a simulated 23505 is counted, not printed; exit codes as specified; no titles or hashes in the output.
- `migrate.mjs` against a scratch DB: 001-005 run twice; with NULL hashes or duplicates 005 prints `deferred ...` with counts, a later dummy file is still applied, the last line is `US-17 uniqueness rule is NOT on`, exit code 2; when clean 005 applies and is a no-op on re-run; 004 does not recreate the non-unique index after 005; a forced non-PV017 error prints file + SQLSTATE only and exits 1; a held lock makes 005 fail with 55P03 within about 5s.
- Owner gate: `ownerToolsEnabled` false without the flag, with `"true"`, with `NODE_ENV=production`, with `VERCEL=1`; true only for `"1"` + non-production + no `VERCEL`.
Playwright: as listed in US-17 (upload twice, different title including untitled re-upload of a titled picture, Show it including a picture not yet loaded, return position and focus, wording and forbidden words, the API `error` text never visible, 44px, delete then re-upload, non-duplicate, two parallel `request.post` calls give exactly one row, 409 body shape). Owner page: 404 when the flag is unset (default e2e server); response headers on `/owner/duplicates` include `X-Robots-Tag: noindex, nofollow`, the page CSP and `Cache-Control: private, no-store`. With the flag (separate project or server): groups render, Delete uses the confirmation, last-picture warning shown.
