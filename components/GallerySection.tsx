import { listPictures, type PicturePage } from "@/lib/services/pictures";
import { logError } from "@/lib/log";
import { Gallery } from "./Gallery";

/** Async Server Component: loads the first page via the service (server-only) and renders the error state on failure. */
export async function GallerySection() {
  let page: PicturePage | null = null;
  try {
    page = await listPictures();
  } catch (e) {
    logError("page / listPictures", e);
  }

  if (!page) {
    return (
      <p role="alert" data-testid="load-error" className="rounded-2xl border border-line bg-surface p-6 text-danger">
        We could not load your pictures. Please try again later.
      </p>
    );
  }
  return <Gallery page={page} />;
}
