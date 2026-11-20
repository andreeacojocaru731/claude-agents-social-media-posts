import { randomBytes } from "node:crypto";

process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");

const inserted: Record<string, unknown>[] = [];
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

import { addPicture, ValidationError } from "@/lib/services/pictures";

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);

describe("US-1 / US-4 addPicture", () => {
  beforeEach(() => (inserted.length = 0));

  it("stores only ciphertext for the image and the title", async () => {
    await addPicture(png, "Holiday");
    const row = inserted[0] as { image_enc: Buffer; title_enc: Buffer; mime_type: string };
    expect(row.image_enc.equals(png)).toBe(false);
    expect(row.image_enc.includes(png.subarray(8, 24))).toBe(false);
    expect(row.title_enc.toString("utf8")).not.toContain("Holiday");
    expect(row.mime_type).toBe("image/png");
  });

  it("rejects non-image content", async () => {
    await expect(addPicture(Buffer.from("hello"), "x")).rejects.toBeInstanceOf(ValidationError);
    expect(inserted).toHaveLength(0);
  });

  it("rejects files over 4MB", async () => {
    const big = Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]);
    await expect(addPicture(big, "x")).rejects.toThrow(/too large/);
  });

  it("rejects empty input", async () => {
    await expect(addPicture(Buffer.alloc(0), "")).rejects.toBeInstanceOf(ValidationError);
  });
});
