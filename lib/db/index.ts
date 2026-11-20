import "server-only";
import { Pool } from "pg";
import { logError } from "@/lib/log";

const g = globalThis as unknown as { pgPool?: Pool };

export function getPool(): Pool {
  if (!g.pgPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const local = /localhost|127\.0\.0\.1/.test(url);
    g.pgPool = new Pool({
      connectionString: url,
      max: 5,
      ssl: local ? false : { rejectUnauthorized: false },
    });
    // An idle-connection error would otherwise crash the process and be logged raw (SEC-15 hardening).
    g.pgPool.on("error", (e) => logError("pg pool", e));
  }
  return g.pgPool;
}
