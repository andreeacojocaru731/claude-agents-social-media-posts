import { sniffMime, titleSchema } from "@/lib/validation";

describe("US-1 validation", () => {
  it("detects real image types by magic bytes", () => {
    expect(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffMime(Buffer.from("GIF89a....", "ascii"))).toBe("image/gif");
    expect(sniffMime(Buffer.from("RIFF....WEBP", "ascii"))).toBe("image/webp");
  });

  it("rejects non-images even if named .jpg", () => {
    expect(sniffMime(Buffer.from("<html>not an image</html>"))).toBeNull();
    expect(sniffMime(Buffer.alloc(0))).toBeNull();
  });

  it("limits title length", () => {
    expect(titleSchema.safeParse("a".repeat(121)).success).toBe(false);
    expect(titleSchema.safeParse("  ok  ").data).toBe("ok");
  });
});
