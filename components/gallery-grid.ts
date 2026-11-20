/** Shared responsive grid for the gallery (server grid, "load more" grid and skeleton must match). */
export const GALLERY_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4";

/** Deterministic (UTC) so server and client render the same text. Example: "14 Nov 2026, 10:32:05 UTC". */
export function formatAdded(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = d.toLocaleTimeString("en-GB", { hour12: false, timeZone: "UTC" });
  return `${date}, ${time} UTC`;
}

/**
 * US-9: unique accessible name per picture: title (or "Untitled picture"), when it was added to the second, and its
 * 1-based position in the list so pictures added within the same second still differ.
 */
export function labelFor(p: { title: string; createdAt: string }, position: number): string {
  const added = formatAdded(p.createdAt);
  return `${p.title || "Untitled picture"}${added ? `, added ${added}` : ""}, number ${position}`;
}

const TYPE_LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "image/gif": "GIF",
  "image/svg+xml": "SVG",
};

/** Allowlisted label for a mime type (anything else prints as "other"). */
export const typeLabel = (mime: string) => (Object.prototype.hasOwnProperty.call(TYPE_LABELS, mime) ? TYPE_LABELS[mime] : "other");
