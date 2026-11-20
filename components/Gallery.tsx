import type { PicturePage } from "@/lib/services/pictures";
import { PictureCard } from "./PictureCard";
import { LoadMore } from "./LoadMore";
import { GALLERY_GRID } from "./gallery-grid";

/** Server Component: empty state or the first page grid. Interactivity lives in PictureCard / LoadMore. */
export function Gallery({ page }: { page: PicturePage }) {
  if (page.items.length === 0) {
    return (
      <div data-testid="empty-state" className="rounded-3xl border border-dashed border-line bg-surface p-10 text-center">
        <p className="text-lg font-medium">No pictures yet</p>
        <p className="mt-1 text-muted">Choose a picture above to add your first one.</p>
      </div>
    );
  }

  return (
    <>
      <ul data-testid="gallery" aria-label="Pictures, newest first" className={GALLERY_GRID}>
        {page.items.map((p, i) => (
          <PictureCard key={p.id} picture={p} position={i + 1} />
        ))}
      </ul>
      {page.nextCursor && <LoadMore key={page.nextCursor} initialCursor={page.nextCursor} startAt={page.items.length} />}
    </>
  );
}
