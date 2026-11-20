"use client";

import { useState } from "react";
import type { PictureDto, PicturePage } from "@/lib/services/pictures";
import { PictureCard } from "./PictureCard";
import { GALLERY_GRID } from "./gallery-grid";

/**
 * Appends older pages via GET /api/pictures?cursor=... (ADR-0003).
 * The parent renders it with key={initialCursor}, so it resets whenever router.refresh() changes the first page.
 */
export function LoadMore({ initialCursor, startAt }: { initialCursor: string; startAt: number }) {
  const [items, setItems] = useState<PictureDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    if (!cursor) return;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/pictures?cursor=${encodeURIComponent(cursor)}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const page = (await res.json()) as PicturePage;
      setItems((prev) => [...prev, ...page.items.filter((n) => !prev.some((o) => o.id === n.id))]);
      setCursor(page.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {items.length > 0 && (
        <ul data-testid="gallery-more" aria-label="More pictures" className={`mt-3 sm:mt-4 ${GALLERY_GRID}`}>
          {items.map((p, i) => (
            <PictureCard key={p.id} picture={p} position={startAt + i + 1} />
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" data-testid="load-more-error" className="mt-4 text-center text-sm text-danger">
          We could not load more pictures. Please try again.
        </p>
      )}
      {cursor && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            aria-busy={loading}
            data-testid="load-more"
            className="min-h-11 rounded-full border border-line bg-surface px-6 font-medium hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
          >
            {loading ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </>
  );
}
