// ADR-0004 s. 10.1: fills content_hash for pictures stored before US-17 and reports groups of identical pictures.
// Run with: npm run db:backfill-hashes -- --yes [--env-file <path>] [--batch 20] [--base-url http://127.0.0.1:3000]
// (the npm script adds --conditions=react-server, which lets this script import the real crypto code; never put that
// flag in NODE_OPTIONS or .env). Runs on the owner's machine only. Deletes and merges nothing.
// Never printed: keys, hashes, plaintext, titles, image bytes, pg error text, DATABASE_URL credentials.
import pg from "pg";
import dotenv from "dotenv";
import { decode } from "./lib/decode.mjs";
import { checkDatabaseUrl, clearPgEnv, connectionConfig, describeTarget, finalStatus, formatGroups, isLocalHost, parseArgs } from "./lib/backfill-helpers.mjs";

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (e) {
  fail(e instanceof Error ? e.message : "Invalid arguments.");
}

// 1. Environment: with --env-file load ONLY that file; otherwise .env.local then .env like migrate.mjs.
if (args.envFile) {
  // override: the chosen file wins over variables already set in the shell (SEC-29), so the printed target is what is used.
  dotenv.config({ path: args.envFile, override: true, quiet: true });
  console.log(`Loaded env file: ${args.envFile.split(/[\\/]/).pop()}`);
} else {
  dotenv.config({ path: ".env.local", quiet: true });
  dotenv.config({ quiet: true });
  console.log("Loaded env files: .env.local, .env (whichever exist)");
}

// SEC-32: PGHOST/PGPORT/PGDATABASE/PGOPTIONS/... (from the shell or the env file) must not change the connection.
const removedPg = clearPgEnv();
if (removedPg.length > 0) console.log(`Ignoring ${removedPg.join(", ")} (set in the environment).`);

const url = process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set.");

// 2. Target confirmation (never the user, password or query string).
let hostname;
try {
  hostname = checkDatabaseUrl(url); // SEC-29/32: plain postgres URL only: no query parameters, one host, a database
  console.log(`Target: ${describeTarget(url)}`);
} catch (e) {
  fail(e instanceof Error && e.message.startsWith("DATABASE_URL must") ? e.message : "DATABASE_URL is not a valid URL.");
}
if (!args.yes) fail("Re-run with --yes to read and update this database.");

// 3. TLS precondition (SEC-06): hosted databases are refused until the shared TLS fix exists.
if (!isLocalHost(hostname)) fail("Hosted databases need the SEC-06 TLS fix first.");

const { loadKey, KEY_VERSION } = await import("../lib/crypto/index.ts");
const { deriveFingerprintKey, fingerprint, HASH_KEY_VERSION } = await import("../lib/crypto/fingerprint.ts");
void KEY_VERSION;

let fpKey;
try {
  fpKey = deriveFingerprintKey(loadKey());
} catch {
  fail("ENCRYPTION_KEY is missing or invalid.");
}
const { decrypt } = await import("../lib/crypto/index.ts");

// SEC-32: explicit settings parsed from the checked URL, so pg never re-interprets scheme or query parameters.
const client = new pg.Client(connectionConfig(url));
let exitCode = 0;
try {
  await client.connect();

  // 6. Preflight.
  const col = await client.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name='pictures' AND column_name='content_hash'`,
  );
  if (col.rowCount === 0) fail("Run npm run db:migrate first.");
  const idx = await client.query(
    `SELECT (to_regclass('pictures_content_hash_key') IS NOT NULL OR to_regclass('pictures_user_content_hash_key') IS NOT NULL) AS on`,
  );
  const indexExists = idx.rows[0].on === true;

  // Fill: keyset over id; titles are never selected.
  let after = "00000000-0000-0000-0000-000000000000";
  let filled = 0;
  let unreadable = 0;
  let skipped = 0;
  const unreadableIds = [];
  for (;;) {
    const { rows } = await client.query(
      `SELECT id, image_enc, image_iv, image_tag, encoding, size_bytes FROM pictures
       WHERE (content_hash IS NULL OR hash_key_version <> $1) AND id > $2 ORDER BY id LIMIT $3`,
      [HASH_KEY_VERSION, after, args.batch],
    );
    if (rows.length === 0) break;
    for (const r of rows) {
      after = r.id;
      let hash;
      try {
        const payload = decode(decrypt({ data: r.image_enc, iv: r.image_iv, tag: r.image_tag }), r.encoding ?? "raw", r.size_bytes);
        hash = fingerprint(payload, fpKey);
        if (hash.length !== 32) throw new Error("fingerprint invariant");
      } catch {
        unreadable++;
        unreadableIds.push(r.id); // listed by id only; the error text is never printed
        continue;
      }
      try {
        const res = await client.query(
          `UPDATE pictures SET content_hash=$1, hash_key_version=$2
           WHERE id=$3 AND (content_hash IS NULL OR hash_key_version <> $2)
             AND NOT EXISTS (SELECT 1 FROM pictures WHERE content_hash=$1 AND id<>$3 AND $4::boolean)`,
          [hash, HASH_KEY_VERSION, r.id, indexExists],
        );
        if (res.rowCount) filled++;
      } catch (e) {
        if (e && e.code === "23505") skipped++; // changed during the run: count only
        else throw e;
      }
    }
  }
  console.log(`Fingerprinted ${filled} picture(s).`);
  if (unreadable > 0) {
    console.log(`Could not be read (${unreadable}): ${unreadableIds.map((i) => (/^[0-9a-f-]{36}$/i.test(i) ? i : "<invalid id>")).join(", ")}`);
  }

  // Report: the hash is grouped by, never selected.
  const groups = (
    await client.query(
      `SELECT array_agg(id ORDER BY created_at, id) AS ids,
              array_agg(mime_type ORDER BY created_at, id) AS mime_types,
              array_agg(created_at ORDER BY created_at, id) AS dates
       FROM pictures WHERE content_hash IS NOT NULL
       GROUP BY content_hash HAVING count(*) > 1 ORDER BY min(created_at)`,
    )
  ).rows;
  if (groups.length > 0) {
    for (const line of formatGroups(groups, args.baseUrl)) console.log(line);
    console.log(`Review and delete copies at ${args.baseUrl}/owner/duplicates (see README, "Duplicate pictures" > "Upgrade order").`);
  }

  // Rows that are still NULL for a reason other than "unreadable" or "changed during the run" (e.g. inserted meanwhile).
  const nullCount = (await client.query(`SELECT count(*)::int AS n FROM pictures WHERE content_hash IS NULL`)).rows[0].n;
  const stillNull = Math.max(0, nullCount - unreadable - skipped);
  const status = finalStatus({ unreadable, skipped, stillNull, groups: groups.length, indexExists });
  for (const line of status.lines) console.log(line);
  exitCode = status.code;
} catch (e) {
  const code = e && typeof e.code === "string" ? e.code : e && typeof e.name === "string" ? e.name : "error";
  console.error(`Backfill failed (${code}).`);
  exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
process.exitCode = exitCode;
