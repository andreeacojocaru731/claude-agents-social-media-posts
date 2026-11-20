# API contract: pictures (owner: architect)

Base path: `/api/pictures`. All routes run on the Node.js runtime and are dynamic, so there is no static caching. There is no authentication yet (SEC-01).
Error body (always JSON): `{ "error": string }`. The message is generic and meant for users. Details go only to server logs, through `logError`, which logs only the context, error name and pg code.
All `/api/*` responses send `X-Robots-Tag: noindex, nofollow` (set in `next.config.ts`).

## GET /api/pictures - list metadata (paged)
Query (validated with zod, `listQuerySchema` in `lib/validation.ts`):

| Param | Type | Rules | Default |
|---|---|---|---|
| `limit` | integer | 1-100 | 24 |
| `cursor` | string | opaque, base64url, max 128 chars; take it from the previous `nextCursor` | none (first page) |

200 `application/json`, `Cache-Control: private, no-store`:
```json
{
  "items": [
    { "id": "uuid", "title": "string (decrypted, may be empty)", "mimeType": "image/png", "sizeBytes": 1234, "createdAt": "ISO-8601" }
  ],
  "nextCursor": "string | null"
}
```
- Items are ordered newest first (`created_at DESC, id DESC`). `nextCursor` is `null` on the last page.
- Image bytes are never included. Use `/api/pictures/{id}/image`.

Errors: `400 { "error": "Invalid request." }` when `limit` or `cursor` is invalid. `500 { "error": "Could not load pictures." }`.

## GET /api/pictures/{id}/image - decrypted image bytes
Path: `id` must be a UUID (zod `idSchema`).

200: the raw bytes, decrypted on the server (and decompressed for SVG). Headers:
- `Content-Type`: the stored `mime_type`, set from magic bytes at upload: `image/jpeg|png|webp|gif|svg+xml`
- `Cache-Control: private, no-store`
- `X-Content-Type-Options: nosniff`
- `Cross-Origin-Resource-Policy: same-origin`
- `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox`
- `Content-Disposition: attachment; filename="picture.svg"` (SVG only, see ADR-0002)

Errors: `400 { "error": "Invalid id." }`, `404 { "error": "Not found." }`, `500 { "error": "Could not load the picture." }` (this includes a failed GCM auth check).

## POST /api/pictures - upload (ADR-0001/0002; 409 added by ADR-0004, US-17)
`multipart/form-data` with `file` (required) and `title` (optional, max 120 characters).

| Status | Body | When |
|---|---|---|
| 201 | `{ "id": "uuid" }` | stored |
| 400 | `{ "error": "<validation message>" }` | validation, size, type, or SVG refused (US-1/US-5). An SVG with nothing to display is also 400 (US-17, see below). |
| 409 | `{ "error": "This picture is already in your gallery.", "code": "duplicate", "id": "uuid" }` | the same picture is already stored (US-17) |
| 500 | `{ "error": "Could not save the picture." }` | anything else (**unchanged**) |

400 messages for SVG (`lib/services/svg.ts`). Both are checked before the duplicate check, so a 400 never becomes a 409:

| `error` | When |
|---|---|
| `This SVG can't be used. Please export it as a plain SVG (no scripts or DTD).` | DTD or entity declaration, not parseable, root element is not `<svg>`, too many elements, or empty or too large after cleaning |
| `This SVG has nothing the app can display. It may use images or text boxes that are removed for safety.` | After cleaning, none of `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text`, `use` is left (for example an SVG whose only content is `<image>` or `<foreignObject>`). Nothing is stored. |

Before US-17, a blank SVG was stored. Those pictures are not changed. The SVG cleaner's behaviour is described in [README, SVG handling](../../README.md#svg-handling).

409 details (US-17, ADR-0004):
- "Same picture" means a byte-identical file. For SVG it means an identical result after sanitising. The title is ignored. The existing picture, including its title, is not changed. No row is added.
- The response has `Cache-Control: private, no-store`. The 201 and 400 responses do not set it.
- The body has exactly these three keys. `code` is the stable, machine-readable value (`"duplicate"`), and clients must branch on `status === 409 && code === "duplicate"`. `id` is the id of the stored picture, looked up after the conflict, so it refers to a picture that exists at answer time. If there are older duplicates that predate the rule, it is the oldest one. The body **never** contains the title, the content hash, sizes, the MIME type or dates.
- `error` is a generic fallback text. The page **must not** show it. The page builds the user-facing wording (US-17: "already in your gallery", never "duplicate", "rejected", "conflict" or "409") and gets the stored title itself through `GET /api/pictures/{id}`. The body is not extended for this purpose.
- Message rule (user decision, ADR-0004 section 9): the "saved as “A”" wording is used whenever the stored title is non-empty and differs from the submitted title (submitted title trimmed, as the server stores it; otherwise exact comparison). Otherwise the same/no-title wording. The stored title is rendered as plain text only.
- Validation runs first. A file that is invalid **and** already stored still returns its 400.
- Only 409 responses have `code`. All other error bodies stay `{ "error": string }`.
- Until migration 005 is applied (it can stay deferred on a database with old pictures; `npm run db:migrate` then ends with `US-17 uniqueness rule is NOT on`), duplicates are refused on a best-effort basis only (ADR-0004 sections 6-7). After 005, two parallel uploads of the same file give exactly one 201 and one 409, never a 500.
- No artificial delay is added to the 409 path.
- **Planned with US-6, not implemented yet** (SEC-23, ADR-0004 section 8): only the caller's own pictures count (`UNIQUE (user_id, content_hash)`, user-scoped lookup, user id bound into the keyed fingerprint), and `id` is always the caller's own picture.

## GET /api/pictures/{id} - metadata of one picture (new, ADR-0004)
Used by the page for the US-17 notice (stored title) and for "Show it": opening the viewer for a picture that is not on a loaded page.
Path: `id` must be a UUID (zod `idSchema`).

200 `application/json`, `Cache-Control: private, no-store`. The body has the same shape as one item of the list:
```json
{ "id": "uuid", "title": "string (decrypted, may be empty)", "mimeType": "image/png", "sizeBytes": 1234, "createdAt": "ISO-8601" }
```
- The service decrypts only this row's title. Image columns are never selected (`getPictureMeta` in `lib/db/pictures.ts`). The image itself comes from `GET /api/pictures/{id}/image`.
- Errors: `400 { "error": "Invalid id." }`, `404 { "error": "Not found." }` and `500 { "error": "Could not load the picture." }` (this includes a failed GCM auth check). All are sent with `Cache-Control: private, no-store`.
- **Planned with US-6, not implemented yet** (SEC-23): another user's id returns 404, the same as an id that does not exist. The same applies to `GET /api/pictures/{id}/image` and `DELETE /api/pictures/{id}`.

Client flow for "Show it" (no navigation, no URL change, so the scroll position is kept):
1. `POST` returns 409 with `id`.
2. `GET /api/pictures/{id}` gives the title, used to pick the message.
3. On "Show it", the viewer opens as an overlay with that DTO, and the image comes from `/api/pictures/{id}/image`.
4. On close, focus returns to "Show it".
If step 2 or 3 returns 404, the picture was deleted in the meantime: clear the notice and show a generic message.

## DELETE /api/pictures/{id} (unchanged)
`204` on success, `400 { "error": "Invalid id." }`, `404 { "error": "Not found." }` or `500 { "error": "Could not delete the picture." }`.
Also used by the owner page `/owner/duplicates` (ADR-0004 section 10.2) after the US-7 confirmation; clients treat 404 as "already gone".

## Not an API: `/owner/duplicates` (ADR-0004 section 10.2)
An owner-only page, not a route handler. It returns 404 unless `OWNER_TOOLS_ENABLED === "1"` and `NODE_ENV !== "production"` and `VERCEL` is unset (checked per request), so it is 404 on every deployment. The variable is set only in a local owner session (README, "Duplicate pictures").

Headers (from `next.config.ts`, `/owner/:path*`): `X-Robots-Tag: noindex, nofollow` and the page CSP. `Cache-Control` must contain `no-store`: Next sets a plain `no-store` on dynamic pages, and that value is what the browser receives. The e2e suite checks `no-store`, not the exact value.
