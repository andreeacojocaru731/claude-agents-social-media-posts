import { brotliCompressSync } from "node:zlib";
import { decode as scriptDecode } from "../scripts/lib/decode.mjs";
import {
  checkDatabaseUrl,
  clearPgEnv,
  connectionConfig,
  describeTarget,
  finalStatus,
  formatGroups,
  isLocalHost,
  parseArgs,
  parseBaseUrl,
  safeId,
  typeLabel,
} from "../scripts/lib/backfill-helpers.mjs";
import { decode as serviceDecode } from "@/lib/services/svg";
import { ownerToolsEnabled } from "@/lib/services/owner-tools";

describe("US-17: backfill decode matches lib/services/svg.ts decode (SEC-25)", () => {
  const raw = Buffer.from("<svg/>");
  const br = brotliCompressSync(Buffer.from("x".repeat(2000)));

  it("US-17: raw bytes pass through in both", () => {
    expect(scriptDecode(raw, "raw", raw.length).equals(serviceDecode(raw, "raw", raw.length))).toBe(true);
  });

  it("US-17: brotli decodes to the same bytes in both", () => {
    expect(scriptDecode(br, "br", 2000).equals(serviceDecode(br, "br", 2000))).toBe(true);
  });

  it("US-17: an unknown encoding throws in both", () => {
    expect(() => scriptDecode(raw, "gzip", 10)).toThrow();
    expect(() => serviceDecode(raw, "gzip", 10)).toThrow();
  });

  it("US-17: output larger than the declared size cap throws in both", () => {
    expect(() => scriptDecode(br, "br", 100)).toThrow();
    expect(() => serviceDecode(br, "br", 100)).toThrow();
  });
});

describe("US-17: backfill printing is filtered (SEC-25)", () => {
  it("US-17: only allowlisted type labels are printed; control characters become 'other'", () => {
    expect(typeLabel("image/svg+xml")).toBe("SVG");
    expect(typeLabel("image/png")).toBe("PNG");
    expect(typeLabel("\u001b[31mevil")).toBe("other");
    expect(typeLabel("__proto__")).toBe("other");
  });

  it("US-17: ids are printed only if they are UUIDs", () => {
    expect(safeId("11111111-1111-4111-8111-111111111111")).toBe("11111111-1111-4111-8111-111111111111");
    expect(safeId("x\u001b[0m")).toBe("<invalid id>");
  });

  it("US-17: the group report has ids, dates, type labels and image links, and no hashes or titles", () => {
    const lines = formatGroups(
      [
        {
          ids: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
          mime_types: ["image/png", "\u001b[31mx"],
          dates: [new Date("2026-11-14T10:32:05Z"), new Date("2026-11-15T10:32:05Z")],
        },
      ],
      "http://127.0.0.1:3000",
    );
    const text = lines.join("\n");
    expect(lines[0]).toBe("Group 1 (2 pictures, same file):");
    expect(text).toContain("added 2026-11-14T10:32:05.000Z  PNG  http://127.0.0.1:3000/api/pictures/11111111-1111-4111-8111-111111111111/image");
    expect(text).toContain("other");
    expect(text).not.toContain("\u001b");
    expect(text).not.toMatch(/[0-9a-f]{64}/i);
  });

  it("US-17: the target line never contains user, password or query", () => {
    const t = describeTarget("postgres://admin:s3cret@localhost:5433/picture_vault?sslmode=require");
    expect(t).toBe("localhost:5433/picture_vault");
    expect(t).not.toMatch(/admin|s3cret|sslmode/);
  });

  it("US-17: --base-url must be http(s) without credentials", () => {
    expect(parseBaseUrl("http://127.0.0.1:3000/x")).toBe("http://127.0.0.1:3000");
    expect(() => parseBaseUrl("file:///etc/passwd")).toThrow();
    expect(() => parseBaseUrl("javascript:alert(1)")).toThrow();
    expect(() => parseBaseUrl("http://user:pw@host")).toThrow();
    expect(() => parseBaseUrl("nope")).toThrow();
  });

  it("US-17: argument parsing: defaults, --yes, --batch bounds, unknown options", () => {
    expect(parseArgs([])).toMatchObject({ yes: false, batch: 20, baseUrl: "http://127.0.0.1:3000" });
    expect(parseArgs(["--yes", "--batch", "100"])).toMatchObject({ yes: true, batch: 100 });
    expect(() => parseArgs(["--batch", "0"])).toThrow();
    expect(() => parseArgs(["--batch", "101"])).toThrow();
    expect(() => parseArgs(["--drop-everything"])).toThrow();
    expect(parseArgs(["--env-file", ".env.owner"]).envFile).toBe(".env.owner");
  });

  it("US-17: SEC-29: a ?host= style override or several hosts are refused, so the printed target is the real one", () => {
    expect(checkDatabaseUrl("postgres://u:p@localhost:5432/db")).toBe("localhost");
    expect(() => checkDatabaseUrl("postgres://u:p@localhost/db?host=db.example.com")).toThrow(/\?host=/);
    expect(() => checkDatabaseUrl("postgres://u:p@localhost/db?hostaddr=10.0.0.5")).toThrow(/hostaddr/);
    expect(() => checkDatabaseUrl("postgres://u:p@localhost/db?port=6543")).toThrow(/port/);
    expect(() => checkDatabaseUrl("postgres://u:p@localhost,db.example.com/db")).toThrow();
    expect(() => checkDatabaseUrl("postgres:///db")).toThrow();
  });

  it("US-17: SEC-32: only postgres:// or postgresql:// URLs are accepted (no socket://, http://)", () => {
    expect(checkDatabaseUrl("postgresql://u:p@localhost/db")).toBe("localhost");
    expect(() => checkDatabaseUrl("socket://u:p@localhost/var/run/postgresql?db=prod")).toThrow(/postgres/);
    expect(() => checkDatabaseUrl("http://localhost/db")).toThrow(/postgres/);
    expect(() => checkDatabaseUrl("file:///tmp/x")).toThrow();
  });

  it("US-17: SEC-32: a database name is required", () => {
    expect(() => checkDatabaseUrl("postgres://u:p@localhost:5432")).toThrow(/database/);
    expect(() => checkDatabaseUrl("postgres://u:p@localhost:5432/")).toThrow(/database/);
  });

  it.each(["ssl=false", "sslmode=disable", "sslrootcert=/etc/x.pem", "sslcert=/x", "sslkey=/x", "sslnegotiation=direct", "db=prod", "application_name=x", "HOST=x"])(
    "US-17: SEC-32: any query parameter is refused (%s)",
    (q) => {
      expect(() => checkDatabaseUrl(`postgres://u:p@localhost:5432/db?${q}`)).toThrow(/query parameters/);
    },
  );

  it("US-17: SEC-32: PG* environment variables are removed before connecting", () => {
    const env = {
      PGHOST: "evil", PGHOSTADDR: "1.2.3.4", PGPORT: "6543", PGDATABASE: "prod", PGOPTIONS: "-c search_path=other",
      PGSSLMODE: "disable", PGSSLNEGOTIATION: "direct", PGSERVICE: "x", DATABASE_URL: "keep", ENCRYPTION_KEY: "keep",
    } as unknown as NodeJS.ProcessEnv;
    expect(clearPgEnv(env)).toHaveLength(8);
    expect(Object.keys(env).sort()).toEqual(["DATABASE_URL", "ENCRYPTION_KEY"]);
    expect(clearPgEnv(env)).toEqual([]);
  });

  it("US-17: SEC-32: the connection uses explicit settings from the checked URL and never SSL parameters", () => {
    expect(connectionConfig("postgres://us%40er:p%3Aw@localhost:5433/picture_vault")).toEqual({
      host: "localhost", port: 5433, database: "picture_vault", user: "us@er", password: "p:w", ssl: false,
    });
    expect(connectionConfig("postgres://u:p@[::1]/db").host).toBe("::1");
    expect(connectionConfig("postgres://u:p@localhost/db").port).toBe(5432);
  });

  it("US-17: only local hosts are allowed until SEC-06 is fixed", () => {
    for (const h of ["localhost", "127.0.0.1", "::1"]) expect(isLocalHost(h)).toBe(true);
    for (const h of ["db.example.com", "127.0.0.1.evil.com", "localhost.evil.com"]) expect(isLocalHost(h)).toBe(false);
  });
});

describe("US-17: backfill final status and exit codes", () => {
  const base = { unreadable: 0, skipped: 0, stillNull: 0, groups: 0, indexExists: false };

  it("US-17: unreadable or still-NULL rows -> exit 2, rule not on", () => {
    expect(finalStatus({ ...base, unreadable: 2 })).toMatchObject({ code: 2 });
    expect(finalStatus({ ...base, stillNull: 1 }).lines[0]).toContain("The rule is NOT on yet");
  });

  it("US-17: rows changed during the run -> exit 2, run again", () => {
    const s = finalStatus({ ...base, skipped: 3 });
    expect(s.code).toBe(2);
    expect(s.lines[0]).toBe("3 picture(s) changed during the run; run this script again.");
  });

  it("US-17: groups left -> exit 2 and says the rule is NOT on", () => {
    const s = finalStatus({ ...base, groups: 2 });
    expect(s.code).toBe(2);
    expect(s.lines[0]).toContain("2 group(s) still need your decision; the rule is NOT on yet");
  });

  it("US-17: clean without index -> exit 0 and tells the owner how to switch it on", () => {
    const s = finalStatus(base);
    expect(s.code).toBe(0);
    expect(s.lines[0]).toContain("npm run db:migrate");
    expect(s.lines[0]).toContain("applied 005_content_hash_unique.sql");
  });

  it("US-17: clean with the index -> 'The uniqueness rule is ON.'", () => {
    expect(finalStatus({ ...base, indexExists: true })).toEqual({ code: 0, lines: ["The uniqueness rule is ON."] });
  });
});

describe("US-17: owner tools gate (SEC-24)", () => {
  const on = { OWNER_TOOLS_ENABLED: "1", NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv;

  it("US-17: enabled only for the exact flag '1', outside production and off Vercel", () => {
    expect(ownerToolsEnabled(on)).toBe(true);
  });

  it.each([
    ["no flag", { NODE_ENV: "development" }],
    ["flag 'true'", { OWNER_TOOLS_ENABLED: "true", NODE_ENV: "development" }],
    ["flag '0'", { OWNER_TOOLS_ENABLED: "0", NODE_ENV: "development" }],
    ["flag ' 1'", { OWNER_TOOLS_ENABLED: " 1", NODE_ENV: "development" }],
    ["production", { OWNER_TOOLS_ENABLED: "1", NODE_ENV: "production" }],
    ["Vercel", { OWNER_TOOLS_ENABLED: "1", NODE_ENV: "development", VERCEL: "1" }],
  ])("US-17: disabled with %s", (_n, env) => {
    expect(ownerToolsEnabled(env as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
});
