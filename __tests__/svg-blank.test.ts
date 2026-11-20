import { randomBytes } from "node:crypto";

process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");

const findPictureIdByHash = jest.fn(async () => null);
const insertPictureIfNew = jest.fn(async () => "id-new");
jest.mock("@/lib/db/pictures", () => ({
  findPictureIdByHash: (...a: unknown[]) => (findPictureIdByHash as jest.Mock)(...a),
  insertPictureIfNew: (...a: unknown[]) => (insertPictureIfNew as jest.Mock)(...a),
  getPictureMeta: jest.fn(),
  getPictureRow: jest.fn(),
  listPictureMeta: jest.fn(),
  deletePictureRow: jest.fn(),
}));

import { addPicture, ValidationError } from "@/lib/services/pictures";
import { hasDrawableContent, sanitizeSvg, SVG_BLANK_MESSAGE } from "@/lib/services/svg";

const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100"';
const svg = (inner: string) => Buffer.from(`<svg ${NS}>${inner}</svg>`);

beforeEach(() => {
  findPictureIdByHash.mockClear();
  insertPictureIfNew.mockClear();
});

describe("US-17: blank SVGs are refused instead of stored (and never treated as copies of each other)", () => {
  it.each([
    ["an <image> element (removed by the cleaner)", '<image width="100" height="100" href="data:image/png;base64,AAAA"/>'],
    ["a <foreignObject> with HTML text", '<foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>'],
    ["no content at all", ""],
    ["only a <g>", "<g/>"],
    ["only <defs> and a <title>", '<defs><linearGradient id="a"><stop offset="0"/></linearGradient></defs><title>x</title>'],
  ])("US-17: %s -> ValidationError with the blank message, nothing stored, no lookup", async (_n, inner) => {
    await expect(addPicture(svg(inner), "t")).rejects.toThrow(SVG_BLANK_MESSAGE);
    await expect(addPicture(svg(inner), "t")).rejects.toBeInstanceOf(ValidationError);
    expect(insertPictureIfNew).not.toHaveBeenCalled();
    expect(findPictureIdByHash).not.toHaveBeenCalled();
  });

  it("US-17: two different image-only SVGs are both refused as blank, never as duplicates of each other", async () => {
    const a = svg('<image width="100" height="100" href="data:image/png;base64,AAAA"/>');
    const b = svg('<image width="100" height="100" href="data:image/png;base64,BBBB"/>');
    await expect(addPicture(a, "a")).rejects.toThrow(SVG_BLANK_MESSAGE);
    await expect(addPicture(b, "b")).rejects.toThrow(SVG_BLANK_MESSAGE);
  });

  it.each([
    ["a rect", '<rect width="10" height="10"/>'],
    ["a circle", '<circle cx="5" cy="5" r="3"/>'],
    ["a path", '<path d="M0 0h10v10z"/>'],
    ["text", '<text x="1" y="9">Hi</text>'],
    ["a shape inside a group", '<g><ellipse cx="5" cy="5" rx="3" ry="2"/></g>'],
  ])("US-17: an SVG with %s is still accepted", async (_n, inner) => {
    expect(await addPicture(svg(inner), "t")).toEqual({ kind: "created", id: "id-new" });
  });

  it("US-17: an SVG whose scripts are stripped but still draws something is accepted", async () => {
    const dirty = svg('<script>alert(1)</script><circle cx="5" cy="5" r="3"/>');
    expect(await addPicture(dirty, "t")).toEqual({ kind: "created", id: "id-new" });
  });

  it("US-17: hasDrawableContent looks at the cleaned output", () => {
    expect(hasDrawableContent(sanitizeSvg(svg('<image href="data:image/png;base64,AAAA"/>')))).toBe(false);
    expect(hasDrawableContent(sanitizeSvg(svg('<rect width="4" height="4"/>')))).toBe(true);
    expect(hasDrawableContent(Buffer.from("<svg/>"))).toBe(false);
  });
});
