import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import dotenv from "dotenv";

// ADR-0004 s. 7: applies db/migrations/*.sql (every file, every run: migrations must be idempotent).
// Output rules (SEC-26): only file names, our own guard message and SQLSTATE codes are printed. Never pg `detail`,
// `hint`, `where`, the query, the stack or DATABASE_URL: a unique/not-null violation detail can contain row values.

/** The one SQLSTATE a guarded migration (005) uses to say "not yet, resolve the data first". */
const DEFERRED_CODE = "PV017";

dotenv.config({ path: ".env.local" });
dotenv.config();

function describe(err) {
  const e = err ?? {};
  return typeof e.code === "string" ? `SQLSTATE ${e.code}` : typeof e.name === "string" ? e.name : "error";
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const local = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });

let failed = false;
let deferred = false;
try {
  await client.connect();
} catch (err) {
  console.error(`failed to connect (${describe(err)})`);
  process.exit(1);
}

try {
  const dir = new URL("../db/migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await client.query(readFileSync(new URL(f, dir), "utf8"));
      console.log("applied", f);
    } catch (err) {
      if (err && err.code === DEFERRED_CODE) {
        // Our own guard message: counts only. Keep going: later migrations do not depend on this one.
        console.log(`deferred ${f}: ${err.message}`);
        deferred = true;
        continue;
      }
      let line = `failed ${f} (${describe(err)})`;
      if (err && (err.code === "55P03" || err.code === "57014")) {
        line += " - the table was busy; run npm run db:migrate again when traffic is low";
      }
      console.error(line);
      failed = true;
      break; // later files may depend on this one
    }
  }
} finally {
  await client.end().catch(() => {});
}

if (failed) process.exitCode = 1;
else if (deferred) {
  console.log("US-17 uniqueness rule is NOT on");
  process.exitCode = 2;
}
