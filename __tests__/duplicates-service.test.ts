import { randomBytes } from "node:crypto";

process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");

const findPictureIdByHash = jest.fn();
const insertPictureIfNew = jest.fn();
jest.mock("@/lib/db/pictures", () => ({
  findPictureIdByHash: (...a: unknown[]) => findPictureIdByHash(...a),
  insertPictureIfNew: (...a: unknown[]) => insertPictureIfNew(...a),
  getPictureMeta: jest.fn(),
  getPictureRow: jest.fn(),
  listPictureMeta: jest.fn(),
  deletePictureRow: jest.fn(),
}));

import { POST } from "@/app/api/pictures/route";
import { addPicture } from "@/lib/services/pictures";
import { deriveFingerprintKey, fingerprint } from "@/lib/crypto/fingerprint";
import { loadKey } from "@/lib/crypto";

const png = (n = 64) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(n)]);
const svg = (inner: string, attrs = "") => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"${attrs}>${inner}</svg>`);

beforeEach(() => {
  findPictureIdByHash.mockReset().mockResolvedValue(null);
  insertPictureIfNew.mockReset().mockResolvedValue("id-new");
});

describe("US-17: addPicture duplicate detection", () => {
  it("US-17: a new picture is stored with a 32-byte fingerprint and the hash key version", async () => {
    const p = png();
    expect(await addPicture(p, "t")).toEqual({ kind: "created", id: "id-new" });
    const row = insertPictureIfNew.mock.calls[0][0];
    expect(row.content_hash.length).toBe(32);
    expect(row.hash_key_version).toBeGreaterThanOrEqual(1);
    expect(row.content_hash.equals(fingerprint(p, deriveFingerprintKey(loadKey())))).toBe(true);
  });

  it("US-17: a lookup hit returns duplicate and never inserts or encrypts", async () => {
    findPictureIdByHash.mockResolvedValue("id-old");
    expect(await addPicture(png(), "x")).toEqual({ kind: "duplicate", id: "id-old" });
    expect(insertPictureIfNew).not.toHaveBeenCalled();
  });

  it("US-17: the same bytes with a different title are still a duplicate (title is not part of the fingerprint)", async () => {
    const p = png();
    await addPicture(p, "A");
    const h1 = insertPictureIfNew.mock.calls[0][0].content_hash as Buffer;
    insertPictureIfNew.mockClear();
    await addPicture(p, "B");
    const h2 = insertPictureIfNew.mock.calls[0][0].content_hash as Buffer;
    expect(h1.equals(h2)).toBe(true);
  });

  it("US-17: parallel upload: insert returns nothing and the lookup finds the winner -> duplicate", async () => {
    findPictureIdByHash.mockResolvedValueOnce(null).mockResolvedValueOnce("id-winner");
    insertPictureIfNew.mockResolvedValue(null);
    expect(await addPicture(png(), "x")).toEqual({ kind: "duplicate", id: "id-winner" });
    expect(insertPictureIfNew).toHaveBeenCalledTimes(1);
  });

  it("US-17: insert returns nothing and the lookup misses -> one retry, then success", async () => {
    findPictureIdByHash.mockResolvedValue(null);
    insertPictureIfNew.mockResolvedValueOnce(null).mockResolvedValueOnce("id-retry");
    expect(await addPicture(png(), "x")).toEqual({ kind: "created", id: "id-retry" });
    expect(insertPictureIfNew).toHaveBeenCalledTimes(2);
  });

  it("US-17: insert returns nothing twice and the lookup misses -> error (500), no endless loop", async () => {
    insertPictureIfNew.mockResolvedValue(null);
    await expect(addPicture(png(), "x")).rejects.toThrow("insert failed");
    expect(insertPictureIfNew).toHaveBeenCalledTimes(2);
  });

  it("US-17: SVGs that differ only in stripped content have the same fingerprint", async () => {
    await addPicture(svg('<circle cx="5" cy="5" r="3"/>'), "a");
    const a = insertPictureIfNew.mock.calls[0][0].content_hash as Buffer;
    insertPictureIfNew.mockClear();
    await addPicture(svg('<script>alert(1)</script><circle cx="5" cy="5" r="3"/>', ' onload="alert(1)"'), "b");
    const b = insertPictureIfNew.mock.calls[0][0].content_hash as Buffer;
    expect(a.equals(b)).toBe(true);
  });

  it("US-17: SVGs with different sanitised output have different fingerprints", async () => {
    await addPicture(svg('<circle cx="5" cy="5" r="3"/>'), "a");
    const a = insertPictureIfNew.mock.calls[0][0].content_hash as Buffer;
    insertPictureIfNew.mockClear();
    await addPicture(svg('<circle cx="5" cy="5" r="4"/>'), "b");
    expect(a.equals(insertPictureIfNew.mock.calls[0][0].content_hash as Buffer)).toBe(false);
  });
});

describe("US-17: POST /api/pictures duplicate response", () => {
  const post = (file: Buffer, title = "") => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(file)], "x.png", { type: "image/png" }));
    form.set("title", title);
    return POST(new Request("http://localhost/api/pictures", { method: "POST", body: form }));
  };

  it("US-17: 409 body is exactly { error, code, id }: no title, hash, size or date", async () => {
    findPictureIdByHash.mockResolvedValue("11111111-1111-4111-8111-111111111111");
    const res = await post(png(), "Secret title");
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["code", "error", "id"]);
    expect(body).toEqual({ error: "This picture is already in your gallery.", code: "duplicate", id: "11111111-1111-4111-8111-111111111111" });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("US-17: a new picture still answers 201", async () => {
    const res = await post(png());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "id-new" });
  });

  it("US-17: no 64-hex-character string or key material is printed on duplicate, race or failure paths", async () => {
    const out: string[] = [];
    const spies = (["log", "error", "warn", "info"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(" "))),
    );
    try {
      findPictureIdByHash.mockResolvedValue("11111111-1111-4111-8111-111111111111");
      await post(png());
      findPictureIdByHash.mockReset().mockResolvedValue(null);
      insertPictureIfNew.mockResolvedValue(null);
      await post(png()); // insert fails twice -> 500, logged by name only
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
    const all = out.join("\n");
    expect(all).not.toMatch(/[0-9a-f]{64}/i);
    expect(all).not.toContain(process.env.ENCRYPTION_KEY as string);
  });
});
