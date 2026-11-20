import { GALLERY_GRID } from "./gallery-grid";

/** Loading state for the gallery (Suspense fallback). */
export function GallerySkeleton({ count = 8 }: { count?: number }) {
  return (
    <div data-testid="gallery-loading" role="status" aria-busy="true">
      <span className="sr-only">Loading pictures…</span>
      <ul aria-hidden="true" className={GALLERY_GRID}>
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="aspect-square w-full animate-pulse bg-line motion-reduce:animate-none" />
            <div className="p-3">
              <div className="h-4 w-2/3 animate-pulse rounded-full bg-line motion-reduce:animate-none" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
