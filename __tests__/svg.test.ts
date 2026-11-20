import { randomBytes } from "node:crypto";
import { brotliCompressSync } from "node:zlib";

process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");

const inserted: Record<string, any>[] = [];
jest.mock("@/lib/db/pictures", () => ({
  findPictureIdByHash: jest.fn(async () => null),
  getPictureMeta: jest.fn(),
  insertPictureIfNew: jest.fn(async (r: Record<string, unknown>) => {
    inserted.push(r);
    return "id-1";
  }),
  listPictureMeta: jest.fn(),
  getPictureRow: jest.fn(),
  deletePictureRow: jest.fn(),
}));

import { decrypt } from "@/lib/crypto";
import { addPicture, getPictureImage, ValidationError } from "@/lib/services/pictures";
import { compress, decode, sanitizeSvg } from "@/lib/services/svg";
import { looksLikeSvg, sniffMime } from "@/lib/validation";
import * as db from "@/lib/db/pictures";

const svg = (inner: string, attrs = "") => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"${attrs}>${inner}</svg>`);
const clean = (b: Buffer) => sanitizeSvg(b).toString("utf8");

describe("US-5 SVG detection", () => {
  it.each([
    ["plain", '<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
    ["xml prolog", '<?xml version="1.0"?>\n<svg></svg>'],
    ["comment first", "<!-- hi --><svg/>"],
    ["BOM", "﻿<svg></svg>"],
    ["self closing", "<svg/>"],
  ])("accepts %s", (_n, s) => expect(sniffMime(Buffer.from(s))).toBe("image/svg+xml"));

  it("rejects non-SVG content", () => {
    expect(looksLikeSvg(Buffer.from("<html><svg></svg></html>"))).toBe(false);
    expect(looksLikeSvg(Buffer.from("<svgfoo></svgfoo>"))).toBe(false);
    expect(looksLikeSvg(Buffer.from("hello"))).toBe(false);
    expect(looksLikeSvg(Buffer.from([0x1f, 0x8b, 0x08, 0x00]))).toBe(false); // .svgz
    expect(looksLikeSvg(Buffer.from("<svg></svg>", "utf16le"))).toBe(false);
    expect(looksLikeSvg(Buffer.from([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe]))).toBe(false); // invalid UTF-8
  });
});

describe("US-5 SVG sanitising", () => {
  const evil: [string, Buffer, RegExp][] = [
    ["script", svg("<script>alert(1)</script><rect width='5' height='5'/>"), /script|alert/i],
    ["onload on root", svg("<rect width='5' height='5'/>", ' onload="alert(1)"'), /onload|alert/i],
    ["onclick on rect", svg("<rect onclick='alert(1)' width='5' height='5'/>"), /onclick|alert/i],
    ["foreignObject", svg("<foreignObject><iframe src='x'/></foreignObject><rect width='5' height='5'/>"), /foreignObject|iframe/i],
    ["javascript href", svg("<a href='javascript:alert(1)'><rect width='5' height='5'/></a>"), /javascript|alert/i],
    ["external use", svg("<use href='https://evil.example/x.svg#a'/><rect width='5' height='5'/>"), /evil/],
    ["external image", svg("<image href='http://evil.example/p.png'/><rect width='5' height='5'/>"), /evil|<image/],
    ["data xlink", svg("<use xlink:href='data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='/><rect width='5' height='5'/>", ' xmlns:xlink="http://www.w3.org/1999/xlink"'), /data:|base64/],
    ["css import", svg("<style>@import url(https://evil.example/a.css);</style><rect width='5' height='5'/>"), /evil|@import/],
    ["style url", svg("<rect style='fill:url(https://evil.example/x)' width='5' height='5'/>"), /evil/],
    ["animate href", svg("<a><animate attributeName='href' to='javascript:alert(1)'/><rect width='5' height='5'/></a>"), /javascript|animate/i],
    ["set", svg("<set attributeName='onmouseover' to='alert(1)'/><rect width='5' height='5'/>"), /<set|alert/],
    ["obfuscated js", svg("<a href='java&#115;cript:alert(1)'><rect width='5' height='5'/></a>"), /javascript|alert/i],
  ];

  it.each(evil)("neutralises %s", (_n, input, bad) => {
    const out = clean(input);
    expect(out).not.toMatch(bad);
    expect(out).toMatch(/^<svg/);
    // svgo turns <rect> into <path>; shapes wrapped in a disallowed <a> are removed with it
    if (!input.toString().includes("<a")) expect(out).toMatch(/<(rect|path)/);
  });

  it("keeps viewBox and local #href", () => {
    const out = clean(svg("<defs><path id='a' d='M0 0h5v5z'/></defs><use href='#a'/>"));
    expect(out).toContain("viewBox");
    expect(out).toMatch(/href="#a"/);
  });

  it.each([
    ["internal entity (billion laughs)", '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><svg>&b;</svg>'],
    ["external entity", '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>'],
    ["bare ENTITY", "<svg><!ENTITY x 'y'></svg>"],
  ])("rejects %s", (_n, s) => {
    expect(() => sanitizeSvg(Buffer.from(s))).toThrow();
  });

  it("rejects too many elements", () => {
    expect(() => sanitizeSvg(Buffer.from(`<svg>${"<g/>".repeat(50_001)}</svg>`))).toThrow(/too many/);
  });
});

describe("US-5 / US-4 SVG storage", () => {
  beforeEach(() => (inserted.length = 0));
  const big = svg(Array.from({ length: 500 }, (_, i) => `<circle cx="${i}" cy="${i % 10}" r="2" fill="#336699"/>`).join(""));

  it("compresses, then encrypts: smaller than the upload, no plaintext, encoding=br", async () => {
    await addPicture(big, "Logo");
    const row = inserted[0];
    expect(row.mime_type).toBe("image/svg+xml");
    expect(row.encoding).toBe("br");
    expect(row.stored_size_bytes).toBeLessThan(row.original_size_bytes);
    expect(row.stored_size_bytes).toBe(row.image_enc.length);
    expect(row.image_enc.toString("latin1")).not.toContain("<svg");
    expect(row.image_enc.toString("latin1")).not.toContain("circle");
  });

  it("roundtrips the sanitised SVG through encrypt/decrypt/decode", async () => {
    await addPicture(big, "Logo");
    const row = inserted[0];
    (db.getPictureRow as jest.Mock).mockResolvedValue({ ...row, id: "id-1" });
    const out = await getPictureImage("id-1");
    expect(out!.mime).toBe("image/svg+xml");
    expect(out!.bytes.toString("utf8")).toBe(sanitizeSvg(big).toString("utf8"));
    expect(out!.bytes.length).toBe(row.size_bytes);
  });

  it("rejects malicious/oversized SVG via ValidationError and stores nothing", async () => {
    await expect(addPicture(Buffer.from("<!DOCTYPE svg [<!ENTITY a 'b'>]><svg/>"), "x")).rejects.toBeInstanceOf(ValidationError);
    const tooBig = Buffer.from(`<svg>${" ".repeat(2 * 1024 * 1024 + 1)}</svg>`);
    await expect(addPicture(tooBig, "x")).rejects.toThrow(/SVG is too large/);
    expect(inserted).toHaveLength(0);
  });

  it("falls back to raw when compression does not help", () => {
    const tiny = Buffer.from("<svg/>");
    expect(compress(tiny).encoding).toBe("raw");
  });

  it("serves legacy raw rows unchanged", async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(32)]);
    await addPicture(png, "p");
    expect(inserted[0].encoding).toBe("raw");
    (db.getPictureRow as jest.Mock).mockResolvedValue({ ...inserted[0], id: "id-1" });
    expect((await getPictureImage("id-1"))!.bytes.equals(png)).toBe(true);
  });

  it("fails on tampered ciphertext", async () => {
    await addPicture(big, "Logo");
    const row: Record<string, any> = { ...inserted[0], id: "id-1" };
    row.image_enc = Buffer.from(row.image_enc);
    row.image_enc[0] ^= 0xff;
    (db.getPictureRow as jest.Mock).mockResolvedValue(row);
    await expect(getPictureImage("id-1")).rejects.toThrow();
  });

  it("decode caps output (decompression bomb) and rejects unknown encodings", () => {
    const bomb = brotliCompressSync(Buffer.alloc(1_000_000, 0x61));
    expect(() => decode(bomb, "br", 100)).toThrow();
    expect(() => decode(Buffer.from("x"), "zstd", 1)).toThrow(/Unknown encoding/);
    expect(decrypt).toBeDefined();
  });
});
