# ADR-0003: Gallery view - paged metadata list, decrypted image endpoint, no caching, noindex

Status: accepted (2026-11-20). Stories: US-2 (see my pictures), US-4 (encrypted at rest). Addresses SEC-14 (no paging) and part of SEC-15 (raw errors logged).

## Context
The gallery already renders every picture in one request: `listPictureMeta()` loads and decrypts **all** titles, and `GET /api/pictures` returns an unbounded array. This gets slower with every upload, and on Vercel it gets close to function time and response size limits. Other gaps:
- The image endpoint sends `Cache-Control: private, max-age=3600`. A deleted picture stays visible from the browser cache for up to an hour, and the decrypted bytes stay on disk in the browser cache.
- The gallery page has no `noindex`, and there is no robots policy. The app has no public marketing page yet, so every page shows user pictures.
- There is no loading state, and the whole `Gallery` component is a Client Component.
- Route handlers log raw error objects. `pg` errors can include row values.

## Decision
1. **Layering** (unchanged): `app/` (page + thin route handlers) -> `lib/services/pictures.ts` (decrypt, cursor, DTO) -> `lib/db/pictures.ts` (parameterised SQL). `lib/crypto` stays standalone and now imports `server-only`. The browser only calls `/api/*` and never talks to the DB.
2. **Keyset pagination** ordered by `(created_at DESC, id DESC)`. Offset paging is not used: it gets slower on deep pages and skips or repeats rows when pictures are added or deleted.
   - The cursor is opaque to clients: `base64url("<created_at UTC, microsecond precision>|<uuid>")`. The DB builds the timestamp text with `to_char(... 'US')`, because a JS `Date` has only millisecond precision and would skip or repeat rows.
   - `limit` is 1-100, default 24. The query fetches `limit + 1` rows to know whether there is a next page. There is no total count, which saves a full scan.
   - Migration `003_gallery_pagination.sql` adds the index `(created_at DESC, id DESC)`.
3. **List endpoint** returns metadata only: id, decrypted title, mime type, size, createdAt. Image columns are never selected. The service decrypts titles, only for the requested page.
4. **Image endpoint** decrypts on the server and returns the bytes with the `mime_type` stored for the row (that type was set from magic bytes at upload). Headers: `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, a sandbox CSP, `X-Robots-Tag: noindex`, and `Content-Disposition: attachment` for SVG (ADR-0002).
5. **Validation**: zod checks the `id` (uuid) and the list query (`limit`, `cursor`). If the cursor can't be decoded, the service throws `ValidationError` and the route returns 400.
6. **Errors**: clients get a generic JSON `{ "error": "<message>" }`. Server logs go through `lib/log.ts` (`logError`), which logs only a context label, the error name and the `pg` error code. It never logs the message, `detail`, stack, keys, titles or bytes.
7. **Runtime**: every route that uses `pg` or `crypto` sets `runtime = "nodejs"` and `dynamic = "force-dynamic"`. Nothing is written to disk.
8. **UI**:
   - `app/page.tsx` stays a Server Component. The gallery section streams inside `<Suspense>` with a skeleton as the loading state.
   - `GallerySection` (server) loads the first page through the service and shows an inline error if that fails. `Gallery` (server) renders the empty state or the grid.
   - Only the interactive parts are Client Components: `PictureCard` (viewer + delete) and `LoadMore` (fetches `/api/pictures?cursor=`). `LoadMore` is keyed on the cursor, so it resets when `router.refresh()` changes the first page after an upload or delete.
9. **Indexing**: page metadata sets `robots: noindex, nofollow`. `app/robots.ts` disallows `/` and `/api/`, because there is no public marketing page yet. `next.config.ts` adds `X-Robots-Tag: noindex, nofollow` to `/` and `/api/*`. When a public marketing page is added, the SEO specialist must narrow the robots rules.

## Consequences
+ Cost per request is bounded (at most 100 titles decrypted). Deep pages stay fast thanks to the index.
+ Deleted pictures disappear right away, and decrypted bytes don't stay in browser or shared caches.
+ The interactive client code is smaller, and the server renders the first page.
- Images are downloaded and decrypted again on every view (`no-store`). Thumbnails or a short `private` max-age with ETag can come later, once there is authentication (SEC-01).
- **Breaking API change**: `GET /api/pictures` now returns `{ items, nextCursor }` instead of an array. The e2e cleanup was updated to match.
- No total count is shown in the heading.
- Pagination does not fix SEC-01 (no authentication). Anyone who can reach the deployment can still list and fetch everything.
