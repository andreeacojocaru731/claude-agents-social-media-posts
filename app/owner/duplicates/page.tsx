import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { DuplicateGroups } from "@/components/DuplicateGroups";
import { listDuplicateGroups, ownerToolsEnabled, type DuplicateGroup } from "@/lib/services/owner-tools";
import { logError } from "@/lib/log";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true } };

/** ADR-0004 s. 10.2 / SEC-24: an owner tool, 404 everywhere unless enabled in a local dev session. */
export default async function OwnerDuplicatesPage() {
  await connection(); // always per request: the gate below must be evaluated at request time
  if (!ownerToolsEnabled()) notFound();

  let groups: DuplicateGroup[] | null = null;
  try {
    groups = await listDuplicateGroups();
  } catch (e) {
    logError("owner/duplicates", e);
  }

  return (
    <>
      <div role="note" data-testid="owner-banner" className="bg-accent px-4 py-2 text-center text-sm font-medium text-accent-fg">
        Owner tool: identical pictures. Not linked from the gallery. Local use only.
      </div>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <h1 className="text-3xl font-semibold tracking-tight">Identical pictures</h1>
        <p className="mt-2 mb-8 text-muted">Pictures that are the same file. Delete the copies you do not want.</p>
        {groups ? (
          <DuplicateGroups groups={groups} />
        ) : (
          <p role="alert" data-testid="owner-error" className="text-danger">
            Could not load the identical pictures.
          </p>
        )}
      </main>
    </>
  );
}
