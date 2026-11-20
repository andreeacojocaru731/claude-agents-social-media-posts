import "server-only";

/**
 * Server-side error logging (ADR-0003, SEC-15). Logs only an allowlisted subset:
 * never the message, `detail`, stack, params, keys, titles or image bytes (pg errors can embed row values).
 */
export function logError(where: string, e: unknown): void {
  const err = e as { name?: unknown; code?: unknown } | null;
  const name = err && typeof err.name === "string" ? err.name : typeof e;
  const code = err && typeof err.code === "string" ? err.code : undefined;
  console.error(JSON.stringify({ level: "error", where, name, code }));
}
