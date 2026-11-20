import { randomBytes, randomUUID } from "node:crypto";

process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");

const listPictureMeta = jest.fn();
jest.mock("@/lib/db/pictures", () => ({
  insertPictureIfNew: jest.fn(),
  findPictureIdByHash: jest.fn(),
  getPictureMeta: jest.fn(),
  listPictureMeta: (...a: unknown[]) => listPictureMeta(...a),
  getPictureRow: jest.fn(),
  deletePictureRow: jest.fn(),
}));

import { encryptText } from "@/lib/crypto";
import { decodeCursor, encodeCursor, listPictures, ValidationError } from "@/lib/services/pictures";
import { DEFAULT_PAGE_SIZE, listQuerySchema, MAX_PAGE_SIZE } from "@/lib/validation";

describe("US-2: listQuerySchema limits", () => {
  it("US-2: defaults to a page of 24 with no cursor", () => {
    const r = listQuerySchema.parse({});
    expect(r.limit).toBe(DEFAULT_PAGE_SIZE);
    expect(DEFAULT_PAGE_SIZE).toBe(24);
    expect(r.cursor).toBeUndefined();
  });

  it("US-2: accepts limit 1 and 100 (coerced from the query string)", () => {
    expect(listQuerySchema.parse({ limit: "1" }).limit).toBe(1);
    expect(listQuerySchema.parse({ limit: "100" }).limit).toBe(MAX_PAGE_SIZE);
  });

  it.each(["0", "-1", "101", "1.5", "abc", "1e3"])("US-2: rejects limit %s", (limit) => {
    expect(listQuerySchema.safeParse({ limit }).success).toBe(false);
  });

  it("US-2: rejects a cursor longer than 128 chars or with non base64url characters", () => {
    expect(listQuerySchema.safeParse({ cursor: "a".repeat(128) }).success).toBe(true);
    expect(listQuerySchema.safeParse({ cursor: "a".repeat(129) }).success).toBe(false);
    for (const cursor of ["a b", "a+b", "a/b", "a=b", "a'; DROP TABLE pictures;--", ""]) {
      expect(listQuerySchema.safeParse({ cursor }).success).toBe(false);
    }
  });
});

describe("US-2: cursor encoding", () => {
  const ts = "2026-11-20T10:11:12.123456Z";

  it("US-2: round-trips timestamp (microseconds) and id", () => {
    const id = randomUUID();
    const c = encodeCursor(ts, id);
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(c)).toEqual({ ts, id });
    expect(listQuerySchema.safeParse({ cursor: c }).success).toBe(true);
  });

  const enc = (s: string) => Buffer.from(s, "utf8").toString("base64url");
  const id = randomUUID();
  it.each([
    ["garbage", "!!!not-a-cursor"],
    ["empty", ""],
    ["no separator", enc(ts)],
    ["bad timestamp", enc(`yesterday|${id}`)],
    ["millisecond-only timestamp", enc(`2026-11-20T10:11:12.123Z|${id}`)],
    ["impossible date", enc(`2026-13-45T10:11:12.123456Z|${id}`)],
    ["Feb 31 (SEC-19)", enc(`2026-02-31T00:00:00.000000Z|${id}`)],
    ["year 0000 (SEC-19)", enc(`0000-01-01T00:00:00.000000Z|${id}`)],
    ["month 13 (SEC-19)", enc(`2026-13-01T00:00:00.000000Z|${id}`)],
    ["hour 24 (SEC-19)", enc(`2026-01-01T24:00:00.000000Z|${id}`)],
    ["bad uuid", enc(`${ts}|not-a-uuid`)],
    ["sql in id", enc(`${ts}|${id}'; DROP TABLE pictures;--`)],
    ["extra part", enc(`${ts}|${id}|extra`)],
  ])("US-2: bad cursor (%s) -> ValidationError", (_n, c) => {
    expect(() => decodeCursor(c)).toThrow(ValidationError);
  });

  it("US-2: listPictures with a bad cursor throws ValidationError and never queries the DB", async () => {
    listPictureMeta.mockClear();
    await expect(listPictures({ cursor: "AAAA" })).rejects.toBeInstanceOf(ValidationError);
    expect(listPictureMeta).not.toHaveBeenCalled();
  });
});

describe("US-2: listPictures paging", () => {
  const mkRow = (i: number) => {
    const t = encryptText(`title ${i}`);
    return {
      id: randomUUID(),
      title_enc: t.data,
      title_iv: t.iv,
      title_tag: t.tag,
      mime_type: "image/png",
      size_bytes: 10,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 100 - i)),
      cursor_ts: `2026-01-01T00:00:${String(59 - i).padStart(2, "0")}.000123Z`,
    };
  };
  const rows = (n: number) => Array.from({ length: n }, (_, i) => mkRow(i));

  beforeEach(() => listPictureMeta.mockReset());

  it("US-2: asks the DB for limit + 1 rows", async () => {
    listPictureMeta.mockResolvedValue([]);
    await listPictures({ limit: 5 });
    expect(listPictureMeta).toHaveBeenCalledWith(6, undefined);
  });

  it("US-2: nextCursor is null when rows <= limit (last page)", async () => {
    listPictureMeta.mockResolvedValue(rows(3));
    const exactly = await listPictures({ limit: 3 });
    expect(exactly.items).toHaveLength(3);
    expect(exactly.nextCursor).toBeNull();

    listPictureMeta.mockResolvedValue(rows(2));
    expect((await listPictures({ limit: 3 })).nextCursor).toBeNull();

    listPictureMeta.mockResolvedValue([]);
    expect(await listPictures({ limit: 3 })).toEqual({ items: [], nextCursor: null });
  });

  it("US-2: with limit + 1 rows returns only limit items and a cursor pointing at the last returned item", async () => {
    const r = rows(4);
    listPictureMeta.mockResolvedValue(r);
    const page = await listPictures({ limit: 3 });
    expect(page.items.map((i) => i.id)).toEqual(r.slice(0, 3).map((x) => x.id));
    expect(page.items[0].title).toBe("title 0");
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor as string)).toEqual({ ts: r[2].cursor_ts, id: r[2].id });
  });

  it("US-2: passes the decoded cursor to the DB layer", async () => {
    listPictureMeta.mockResolvedValue([]);
    const id = randomUUID();
    const ts = "2026-11-20T10:11:12.123456Z";
    await listPictures({ limit: 2, cursor: encodeCursor(ts, id) });
    expect(listPictureMeta).toHaveBeenCalledWith(3, { ts, id });
  });

  it("US-2: items expose only metadata (no image or ciphertext fields)", async () => {
    listPictureMeta.mockResolvedValue(rows(1));
    const [item] = (await listPictures({ limit: 1 })).items;
    expect(Object.keys(item).sort()).toEqual(["createdAt", "id", "mimeType", "sizeBytes", "title"]);
  });
});
