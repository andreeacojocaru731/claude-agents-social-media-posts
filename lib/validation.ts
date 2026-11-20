import { z } from "zod";

export const MAX_BYTES = 4 * 1024 * 1024;
export const MAX_SVG_INPUT_BYTES = 2 * 1024 * 1024;
export const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"] as const;
export type AllowedMime = (typeof ALLOWED_MIME)[number];
export type Encoding = "raw" | "br";

export const titleSchema = z.string().trim().max(120);
export const idSchema = z.string().uuid();

// ADR-0003: keyset pagination for the gallery list.
export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 100;
export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z
    .string()
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

/** True if the bytes look like an SVG document: valid UTF-8, optional BOM/xml prolog/comments, then <svg. */
export function looksLikeSvg(b: Buffer): boolean {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, Math.min(b.length, 4096)));
  } catch {
    // a multi-byte character may be cut at the 4096 boundary: retry on the whole buffer
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      return false;
    }
  }
  let s = text.replace(/^﻿/, "");
  for (;;) {
    const before = s;
    s = s.replace(/^\s+/, "").replace(/^<\?xml[\s\S]*?\?>/, "").replace(/^<!--[\s\S]*?-->/, "");
    if (s === before) break;
  }
  return /^<svg[\s>/]/.test(s);
}

/** Detect the real type from magic bytes / content (never trust the client MIME). */
export function sniffMime(b: Buffer): AllowedMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 6 && ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString("ascii"))) return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (looksLikeSvg(b)) return "image/svg+xml";
  return null;
}
