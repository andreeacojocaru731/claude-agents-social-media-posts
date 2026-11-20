// Pure helpers for scripts/backfill-content-hash.mjs (ADR-0004 s. 10.1). No I/O, so they are unit-tested.
// SEC-25/SEC-26: everything printed is filtered here; hashes, titles, keys and pg error text are never printed.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TYPE_LABELS = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "image/gif": "GIF",
  "image/svg+xml": "SVG",
};

/** Allowlisted label for a DB-sourced mime type: anything else (incl. control characters) prints as "other". */
export function typeLabel(mime) {
  return Object.prototype.hasOwnProperty.call(TYPE_LABELS, mime) ? TYPE_LABELS[mime] : "other";
}

/** Ids are printed only if they are real UUIDs. */
export function safeId(id) {
  return typeof id === "string" && UUID.test(id) ? id : "<invalid id>";
}

export function isLocalHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

/**
 * SEC-29 / SEC-32: pg lets the URL scheme and query parameters (?host=, ?hostaddr=, ?port=, ?db=, ?ssl=, ?sslmode=,
 * ?sslrootcert=, ...) change where and how it connects, so the printed target could differ from the real one. The
 * script only accepts a plain `postgres://user:pass@host:port/database` URL: scheme postgres/postgresql, exactly one
 * host, a database name and NO query parameters. Returns the hostname.
 */
export function checkDatabaseUrl(databaseUrl) {
  const u = new URL(databaseUrl);
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") throw new Error("DATABASE_URL must use postgres:// or postgresql://.");
  if (!u.hostname || u.hostname.includes(",")) throw new Error("DATABASE_URL must name exactly one host.");
  if (!decodeURIComponent(u.pathname.replace(/^\//, ""))) throw new Error("DATABASE_URL must name a database.");
  for (const key of u.searchParams.keys()) {
    throw new Error(`DATABASE_URL must not have query parameters (found ?${key.slice(0, 20)}=).`);
  }
  return u.hostname;
}

/** libpq-style variables that pg reads for fields the URL leaves out (or always, like PGOPTIONS). */
export const PG_ENV_VARS = [
  "PGHOST", "PGHOSTADDR", "PGPORT", "PGDATABASE", "PGOPTIONS", "PGSSLMODE", "PGSSLNEGOTIATION", "PGSERVICE",
];

/** SEC-32: removes them so nothing from the shell or an env file can change the connection. Returns the names removed. */
export function clearPgEnv(env = process.env) {
  const removed = [];
  for (const name of PG_ENV_VARS) {
    if (name in env) {
      delete env[name];
      removed.push(name);
    }
  }
  return removed;
}

/** Explicit connection settings parsed from an already-checked URL, so pg does not re-interpret the URL. */
export function connectionConfig(databaseUrl) {
  const u = new URL(databaseUrl);
  return {
    host: u.hostname.replace(/^\[|\]$/g, ""),
    port: u.port ? Number(u.port) : 5432,
    database: decodeURIComponent(u.pathname.replace(/^\//, "")),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    ssl: false,
  };
}

/** `host:port/database` of a database URL, never the user, password or query string. */
export function describeTarget(databaseUrl) {
  const u = new URL(databaseUrl);
  return `${u.hostname}:${u.port || "5432"}/${decodeURIComponent(u.pathname.replace(/^\//, ""))}`;
}

/** Returns the origin of an http(s) URL without credentials; throws otherwise. */
export function parseBaseUrl(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error("--base-url must be a valid http(s) URL");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("--base-url must be http or https");
  if (u.username || u.password) throw new Error("--base-url must not contain credentials");
  return u.origin;
}

/** `--yes`, `--env-file <path>`, `--batch <1-100>`, `--base-url <url>`. Throws on anything else. */
export function parseArgs(argv) {
  const out = { yes: false, envFile: undefined, batch: 20, baseUrl: "http://127.0.0.1:3000" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes") out.yes = true;
    else if (a === "--env-file") out.envFile = argv[++i];
    else if (a === "--batch") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("--batch must be an integer from 1 to 100");
      out.batch = n;
    } else if (a === "--base-url") out.baseUrl = argv[++i] ?? "";
    else throw new Error(`Unknown option ${String(a).slice(0, 40)}`);
  }
  if (out.envFile !== undefined && !out.envFile) throw new Error("--env-file needs a path");
  out.baseUrl = parseBaseUrl(out.baseUrl);
  return out;
}

/** Report lines for groups of identical pictures: ids (UUID-checked), UTC dates, type labels and image links. */
export function formatGroups(groups, origin) {
  const lines = [];
  groups.forEach((g, i) => {
    lines.push(`Group ${i + 1} (${g.ids.length} pictures, same file):`);
    g.ids.forEach((id, j) => {
      const sid = safeId(id);
      const when = g.dates[j] instanceof Date && !Number.isNaN(g.dates[j].getTime()) ? g.dates[j].toISOString() : "unknown date";
      const link = sid === "<invalid id>" ? "" : `  ${origin}/api/pictures/${sid}/image`;
      lines.push(`  ${sid}  added ${when}  ${typeLabel(g.mime_types[j])}${link}`);
    });
  });
  return lines;
}

/** Final status lines and exit code (ADR-0004 s. 10.1). `result` counts only; never any row data. */
export function finalStatus({ unreadable, skipped, stillNull, groups, indexExists }) {
  if (unreadable > 0 || stillNull > 0) {
    return { code: 2, lines: [`${unreadable + stillNull} picture(s) could not be fingerprinted (listed above). The rule is NOT on yet.`] };
  }
  if (skipped > 0) {
    return { code: 2, lines: [`${skipped} picture(s) changed during the run; run this script again.`] };
  }
  if (groups > 0) {
    return {
      code: 2,
      lines: [`${groups} group(s) still need your decision; the rule is NOT on yet. Delete the copies you don't want, then run this script again.`],
    };
  }
  if (indexExists) return { code: 0, lines: ["The uniqueness rule is ON."] };
  return {
    code: 0,
    lines: [
      'No duplicates left. You can now apply the uniqueness migration: npm run db:migrate. The rule is on once it prints "applied 005_content_hash_unique.sql".',
    ],
  };
}
