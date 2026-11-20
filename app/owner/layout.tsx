import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ownerToolsEnabled } from "@/lib/services/owner-tools";

/**
 * ADR-0004 s. 10.2 / SEC-24: the gate for every /owner/* route. It lives in the layout so it runs before the page's
 * loading boundary starts streaming: a streamed response would already be a 200, and notFound() could not change it.
 */
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  await connection(); // evaluated per request, never at build time
  if (!ownerToolsEnabled()) notFound();
  return children;
}
