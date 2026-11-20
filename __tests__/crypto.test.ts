import { randomBytes } from "node:crypto";
import { decrypt, decryptText, encrypt, encryptText, loadKey } from "@/lib/crypto";

const key = randomBytes(32);

describe("US-4 crypto", () => {
  it("roundtrips bytes", () => {
    const plain = randomBytes(1000);
    expect(decrypt(encrypt(plain, key), key).equals(plain)).toBe(true);
  });

  it("roundtrips text and does not store plaintext", () => {
    const e = encryptText("My secret title", key);
    expect(e.data.toString("utf8")).not.toContain("secret");
    expect(decryptText(e, key)).toBe("My secret title");
  });

  it("uses a unique IV per call", () => {
    const a = encrypt(Buffer.from("same"), key);
    const b = encrypt(Buffer.from("same"), key);
    expect(a.iv.equals(b.iv)).toBe(false);
    expect(a.data.equals(b.data)).toBe(false);
  });

  it("detects tampered ciphertext", () => {
    const e = encrypt(Buffer.from("hello world"), key);
    e.data[0] ^= 0xff;
    expect(() => decrypt(e, key)).toThrow();
  });

  it("detects tampered tag", () => {
    const e = encrypt(Buffer.from("hello world"), key);
    e.tag[0] ^= 0xff;
    expect(() => decrypt(e, key)).toThrow();
  });

  it("fails with the wrong key", () => {
    const e = encrypt(Buffer.from("hello"), key);
    expect(() => decrypt(e, randomBytes(32))).toThrow();
  });

  it("rejects a missing or badly sized key", () => {
    expect(() => loadKey("")).toThrow(/not set/);
    expect(() => loadKey(Buffer.from("short").toString("base64"))).toThrow(/32 bytes/);
  });
});
