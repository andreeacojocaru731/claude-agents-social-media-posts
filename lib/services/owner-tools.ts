import "server-only";
import { listDuplicateGroups as listGroupRows } from "@/lib/db/pictures";

/** ADR-0004 s. 10.2 / SEC-24: owner tools are off unless the flag is exactly "1", outside production and off Vercel. */
export function ownerToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OWNER_TOOLS_ENABLED === "1" && env.NODE_ENV !== "production" && !env.VERCEL;
}

export type DuplicateGroup = { pictures: { id: string; mimeType: string; createdAt: string }[] };

const MAX_GROUPS = 100;

/** Groups of pictures with the same fingerprint. Ids, types and dates only: no titles, no hashes. */
export async function listDuplicateGroups(): Promise<DuplicateGroup[]> {
  const rows = await listGroupRows(MAX_GROUPS);
  return rows.map((r) => ({
    pictures: r.ids.map((id, i) => ({ id, mimeType: r.mime_types[i], createdAt: r.dates[i].toISOString() })),
  }));
}
