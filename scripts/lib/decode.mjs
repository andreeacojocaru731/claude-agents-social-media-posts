import { brotliDecompressSync } from "node:zlib";

// Plain module (no aliases, no svgo) so the backfill script can use it. It must behave exactly like `decode` in
// lib/services/svg.ts; __tests__/backfill-decode.test.ts proves the parity (ADR-0004 s. 10.1, SEC-25).
const MAX_BYTES = 4 * 1024 * 1024;

/** Accepts only "raw" and "br"; anything else throws. Output is capped like the image route. */
export function decode(buf, encoding, sizeBytes) {
  if (encoding === "raw") return buf;
  if (encoding === "br") return brotliDecompressSync(buf, { maxOutputLength: Math.min(sizeBytes, MAX_BYTES) });
  throw new Error("Unknown encoding");
}
