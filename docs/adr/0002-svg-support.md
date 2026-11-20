# ADR-0002: SVG upload - sanitise, minify, Brotli-compress, then encrypt

Status: accepted and implemented (2026-11-20). Still open: security-engineer review/threat model.

Implementation note: svgo converts shapes (e.g. <rect>) to <path>; the allowlist plugin drops attributes by name pattern plus value scanning (javascript:, data:, non-local url(), @import) instead of a fixed attribute list.

## Context
Users want to upload SVG in addition to JPEG/PNG/WebP/GIF. SVG is XML text: it is large and highly compressible, it stays sharp at any size, and it can carry active content (`<script>`, `on*=` handlers, `<foreignObject>` HTML, `javascript:`/external `href`, CSS `url()`/`@import`, DOCTYPE entities (XXE, "billion laughs")). Today `/api/pictures/[id]/image` serves bytes from our own origin. Opening that URL directly would run any script in the SVG (stored XSS). An `<img>` tag does not run scripts, but someone can still open the URL directly.
AES-GCM ciphertext cannot be compressed, so any compression must happen **before** `encrypt()`. Limits from ADR-0001 still apply: Vercel functions, no disk, 4.5MB request body, 4MB app limit.

Probe run with `svgo@4.1.0` (Node 24): `preset-default` keeps `<script>`, `onload` and `<foreignObject>`, so svgo alone is **not** a sanitiser. svgo's parser **expands internal DOCTYPE entities** (a 330-byte input grew to 1.2KB; nesting more levels makes it grow exponentially). It rejects external (`SYSTEM`) entities. A 128KB generated SVG went to 31KB after svgo and 2.9KB after Brotli q11 (45 ms). `brotliDecompressSync({maxOutputLength})` throws `ERR_BUFFER_TOO_LARGE` as expected.

## Options
| | Storage | Fidelity | Security | Vercel |
|---|---|---|---|---|
| **A. Allowlist-sanitise + svgo minify + Brotli (node:zlib) + encrypt** | best for vector art (typically 70-95% smaller than the upload) | stays vector | allowlist removes active content; strict headers as a second layer | pure JS, ~11MB node_modules, no native code |
| A'. Same, sanitise with `dompurify@3.4.18` + `jsdom@31.0.1` (or `isomorphic-dompurify@4.8.0`) | same | same | well-tested sanitiser | jsdom is heavy (many deps, slow cold start, bigger bundle). DOMPurify is HTML-focused and runs without svgo's minify step |
| B. Rasterise to WebP with `sharp@0.35.5` | worse for line art; fixed resolution; must pick a size | **lost**: no longer vector | best (output has no active content) | native libvips binary per platform, large; SVG rendering (librsvg) has its own attack surface |
| C. Store the sanitised SVG uncompressed | 3-10x larger than A | vector | same as A | trivial |

Raster types (JPEG/PNG/WebP/GIF) are already compressed (DCT/DEFLATE/VP8/LZW). Brotli saves about 0-2% on them and costs CPU, so they stay `raw`.

## Decision
Option **A**. One new dependency: **`svgo@4.1.0`** (checked on npm 2026-11-20; deps sax 1.6.1, css-tree, csso, css-select). Compression uses the built-in `node:zlib` Brotli, so no extra package.

### Upload pipeline (`lib/services/pictures.ts` -> new `lib/services/svg.ts`, server-only)
1. `bytes.length <= MAX_BYTES` (4MB, unchanged). If the type is SVG, also `<= MAX_SVG_INPUT_BYTES = 2MB` (limits svgo CPU and memory).
2. `sniffMime` (in `lib/validation.ts`) returns `image/svg+xml` when: the bytes are valid UTF-8 (`new TextDecoder("utf-8",{fatal:true})`), and after an optional BOM, whitespace, one optional `<?xml ...?>` and comments, the text starts with `<svg` followed by whitespace, `>` or `/`. Binary types are checked first. gzip/`.svgz` and UTF-16 are rejected.
3. **Reject** (400) when the text contains `<!DOCTYPE` or `<!ENTITY` (case-insensitive) **before parsing**. This blocks entity expansion and XXE. Legitimate SVGs do not need DTDs.
4. `optimize(text, { multipass: true, plugins: ["preset-default", "removeScripts", sanitizeAllowlist] })`. Keep `viewBox`: svgo v4 does not remove it by default, so `removeViewBox` and `removeDimensions` must not be enabled. `sanitizeAllowlist` is our custom svgo plugin and runs **last**:
   - Elements: allowlist only (svg, g, defs, symbol, use, path, rect, circle, ellipse, line, polyline, polygon, text, tspan, textPath, linearGradient, radialGradient, stop, pattern, clipPath, mask, marker, filter + fe* primitives except feImage, title, desc, style). Anything else is removed, including script, foreignObject, iframe, image, animate*, set, a, feImage.
   - Attributes: allowlist of presentation/geometry attributes. Removes every `on*` attribute and every namespaced attribute except `xlink:href`.
   - `href`/`xlink:href`: allowed only when the value starts with `#`. Otherwise the attribute is removed (this covers external URLs, `javascript:` and `data:`).
   - `style` attribute and `<style>` text: removed if they contain `url(` that does not start with `url(#`, `@import`, `expression(`, or `javascript:`.
   - The root element must be `<svg>`. Element count must be at most 50,000, otherwise a `ValidationError` is thrown.
5. The sanitised output must be non-empty and `<= MAX_BYTES`. If not, reject.
6. `compressed = brotliCompressSync(out, {QUALITY: 11, MODE: TEXT, SIZE_HINT: out.length})`. If `compressed.length >= out.length`, store `raw`.
7. `encrypt(payload)`, then INSERT with `encoding`, `size_bytes = out.length` (the served size), `original_size_bytes = upload length` and `stored_size_bytes = ciphertext length`.
8. Raster types: steps 1, 2 and 7 only, with `encoding='raw'`. This is the current behaviour.

### Read pipeline
`decrypt()`. If `encoding='br'`, run `brotliDecompressSync(buf, { maxOutputLength: min(size_bytes, MAX_BYTES) })` (blocks decompression bombs and tampered rows). An unknown `encoding` causes a 500 with a generic message. The response is always the decoded body: we do not pass `Content-Encoding: br` through, and Vercel compresses responses itself.

### Migration `db/migrations/002_svg_encoding.sql` (must be idempotent: `scripts/migrate.mjs` re-runs every file)
```sql
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS encoding TEXT NOT NULL DEFAULT 'raw';
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS original_size_bytes INTEGER;
ALTER TABLE pictures ADD COLUMN IF NOT EXISTS stored_size_bytes INTEGER;
UPDATE pictures SET original_size_bytes = size_bytes WHERE original_size_bytes IS NULL;
UPDATE pictures SET stored_size_bytes = octet_length(image_enc) WHERE stored_size_bytes IS NULL;
ALTER TABLE pictures ALTER COLUMN original_size_bytes SET NOT NULL;
ALTER TABLE pictures ALTER COLUMN stored_size_bytes SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pictures_encoding_chk') THEN
    ALTER TABLE pictures ADD CONSTRAINT pictures_encoding_chk CHECK (encoding IN ('raw','br'));
  END IF;
END $$;
```
Existing rows become `encoding='raw'`, so they keep working without being re-encrypted. `size_bytes` keeps its meaning (the size of the bytes served), so `PictureDto` stays compatible.

### Contract changes
- `lib/validation.ts`: `ALLOWED_MIME` adds `"image/svg+xml"`, plus `MAX_SVG_INPUT_BYTES` and `Encoding = "raw" | "br"`. Validation stays on the server.
- `lib/db/pictures.ts`: `PictureRow` and `insertPicture` add `encoding`, `original_size_bytes` and `stored_size_bytes`. `listPictureMeta` is unchanged.
- `POST /api/pictures`: 201 `{id}`. 400 with a generic message for: wrong type, too large, DOCTYPE/entities, a non-`<svg>` root, too many elements, or an empty result after sanitising. Use one SVG message: "This SVG can't be used. Please export it as a plain SVG (no scripts or DTD)." 500 for anything else. Never log SVG content.
- `GET /api/pictures/[id]/image` sends these headers on **all** types:
  `Content-Type` (from the row), `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=3600`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox`.
  For SVG it also sends `Content-Disposition: attachment; filename="picture.svg"` (opening the URL directly downloads the file instead of rendering it on our origin; `<img>` ignores this header).
- `PictureDto` is unchanged. Optionally it could expose `storedSizeBytes` later.

## Test cases (automated-tester)
Unit (Jest):
- `sniffMime`: SVG with and without `<?xml?>`, BOM, leading comment, and `<svg>` / `<svg ` / `<svg/`. Rejects `<html>`, `<svgfoo`, gzip (.svgz), UTF-16, invalid UTF-8, plain text. Existing JPEG/PNG/GIF/WebP still detected.
- Rejection (400, nothing inserted): `<!DOCTYPE>` with internal entity ("billion laughs"), `<!ENTITY x SYSTEM "file:///etc/passwd">`, root `<html>`, more than 50k elements, SVG input over 2MB, any file over 4MB.
- Sanitising (output must not contain the payload, and must still contain the shapes): `<script>`, `<svg onload=...>`, `<rect onclick=...>`, `<foreignObject><iframe/></foreignObject>`, `<a href="javascript:...">`, `<use href="https://evil/x.svg#a">`, `<image href="http://...">`, `xlink:href="data:text/html..."`, `<style>@import url(https://evil)</style>`, `style="background:url(https://evil)"`, `<animate attributeName="href" to="javascript:...">`, `<set>`. `href="#id"` is kept and `viewBox` is kept.
- Storage: SVG row has `encoding='br'`, `stored_size_bytes < original_size_bytes`, and `image_enc` contains neither `<svg` nor the plaintext. Raster row has `encoding='raw'`. Incompressible tiny SVG falls back to `raw`.
- Read: roundtrip gives back the sanitised SVG byte for byte. A row from before the migration (`raw`) still serves. Tampered ciphertext or tag gives 500. `br` payload larger than `size_bytes` gives 500 (maxOutputLength). Unknown encoding gives 500.
- Migration: running 001 then 002 twice succeeds, and existing rows are backfilled.
- Headers: CSP sandbox, nosniff, CORP and, for SVG, `Content-Disposition: attachment`.

E2E (Playwright):
- US-1: upload a valid SVG, it appears in the gallery and the viewer, and the `<img>` has non-zero size.
- Upload a malicious SVG, it is either rejected or sanitised. Navigating to the image URL directly shows no dialog (`page.on('dialog')` never fires).
- An SVG without width/height but with a viewBox renders in the grid (object-cover).

## UI impact
- `UploadForm`: `accept` adds `image/svg+xml`. Copy changes to "JPEG, PNG, WebP, GIF or SVG, up to 4MB". The client checks only the 4MB limit; the 2MB SVG limit and all other validation stay on the server. The preview uses `<img>` with an object URL, which is safe because `<img>` does not run scripts.
- `Gallery`: no change. `<img>` blocks scripts and external loads inside SVGs. Direct navigation is covered by the CSP sandbox plus `attachment`. Never render SVGs inline (`dangerouslySetInnerHTML`, `<object>`, `<embed>`, `<iframe>`).
- Follow-up: the PO updates the US-1 acceptance criteria. The security-engineer writes `docs/security/` notes for SVG. A possible later improvement is to bind `mime_type`/`encoding` as AES-GCM AAD (that needs a crypto API change and a `key_version`-style flag).

## Consequences
+ SVG stays vector. Storage per SVG drops sharply. Only one pure-JS dependency is added. Existing rows work unchanged.
- We maintain our own allowlist plugin (keep it small and fully tested). Some SVGs that use rare features (`<image>`, animation, external fonts, DTDs) are rejected or changed. Brotli q11 costs about 50 ms per 100KB at upload.
