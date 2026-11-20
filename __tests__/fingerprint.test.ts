import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deriveFingerprintKey, fingerprint, HASH_KEY_VERSION } from "@/lib/crypto/fingerprint";

// Obviously fake test key: bytes 0x00..0x1f. Never a real key.
const K_TEST = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
const P_TEST = Buffer.from("picture-vault known answer");

// Expected values computed INDEPENDENTLY of lib/crypto/fingerprint.ts (SEC-27), with Python's hmac/hashlib
// (RFC 5869 HKDF-SHA256 by hand: PRK = HMAC(zero salt, ikm); OKM = HMAC(PRK, info || 0x01)) and confirmed with
// `openssl dgst -sha256 -mac HMAC -macopt hexkey:<fpKey>`.
const FP_KEY_HEX = "87c2b079f5a528cd092a969fbfcff846997b55fa489503988b85f59914f8e4b4";
const MAC_HEX = "018618e0cabecc8fc907dacd6d2beb990bdfa5dd28576f7e3f106e427db648f0";

describe("US-17: fingerprint (ADR-0004)", () => {
  it("US-17: known-answer vectors match (label, salt, length and encoding cannot change silently)", () => {
    const fpKey = deriveFingerprintKey(K_TEST);
    expect(fpKey.toString("hex")).toBe(FP_KEY_HEX);
    expect(fingerprint(P_TEST, fpKey).toString("hex")).toBe(MAC_HEX);
  });

  it("US-17: is stable for the same bytes and key, 32 bytes long", () => {
    const k = deriveFingerprintKey(K_TEST);
    const a = fingerprint(P_TEST, k);
    expect(a.length).toBe(32);
    expect(a.equals(fingerprint(Buffer.from(P_TEST), k))).toBe(true);
  });

  it("US-17: differs for different bytes", () => {
    const k = deriveFingerprintKey(K_TEST);
    expect(fingerprint(Buffer.from("a"), k).equals(fingerprint(Buffer.from("b"), k))).toBe(false);
  });

  it("US-17: differs for a different master key (one ENCRYPTION_KEY per environment)", () => {
    const a = fingerprint(P_TEST, deriveFingerprintKey(K_TEST));
    const b = fingerprint(P_TEST, deriveFingerprintKey(randomBytes(32)));
    expect(a.equals(b)).toBe(false);
  });

  it("US-17: is not a plain hash a database reader could compute (not sha256 of the bytes)", () => {
    const plain = createHash("sha256").update(P_TEST).digest();
    expect(fingerprint(P_TEST, deriveFingerprintKey(K_TEST)).equals(plain)).toBe(false);
  });

  it("US-17: the derived key is not the encryption key", () => {
    expect(deriveFingerprintKey(K_TEST).equals(K_TEST)).toBe(false);
  });

  it.each([0, 16, 31, 33, 64])("US-17: deriveFingerprintKey and fingerprint throw for a %i-byte key (SEC-27)", (n) => {
    expect(() => deriveFingerprintKey(Buffer.alloc(n))).toThrow("invalid key length");
    expect(() => fingerprint(P_TEST, Buffer.alloc(n))).toThrow("invalid key length");
  });

  it("US-17: error messages carry no key material", () => {
    const bad = Buffer.alloc(16, 0xab);
    try {
      deriveFingerprintKey(bad);
    } catch (e) {
      expect(String((e as Error).message)).not.toMatch(/ab|171/i);
    }
  });

  it("US-17: HASH_KEY_VERSION is a positive integer", () => {
    expect(Number.isInteger(HASH_KEY_VERSION) && HASH_KEY_VERSION >= 1).toBe(true);
  });

  it("US-17: lib/crypto/fingerprint.ts imports only node:crypto and server-only (the backfill script loads it directly)", () => {
    const src = readFileSync(join(process.cwd(), "lib/crypto/fingerprint.ts"), "utf8");
    const specs = [...src.matchAll(/^\s*import\s+(?:[^"']*from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(specs.sort()).toEqual(["node:crypto", "server-only"]);
  });
});
