import { expect, type APIRequestContext } from "@playwright/test";

// 1x1 transparent PNG
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

let n = 0;
/** A PNG that renders but has distinct bytes (trailing data after IEND is ignored by browsers). */
export const uniquePng = () => Buffer.concat([PNG, Buffer.from(`unique-${++n}-${Date.now()}-${Math.random()}`)]);

export async function post(request: APIRequestContext, file: Buffer, title = "", type = "image/png") {
  return request.post("/api/pictures", { multipart: { title, file: { name: "x", mimeType: type, buffer: file } } });
}

export async function upload(request: APIRequestContext, title = "", file = uniquePng()): Promise<string> {
  const res = await post(request, file, title);
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** Test database only (guarded in playwright.config.ts): delete every picture. */
export async function clearAll(request: APIRequestContext) {
  for (;;) {
    const { items } = (await (await request.get("/api/pictures?limit=100")).json()) as { items: { id: string }[] };
    if (items.length === 0) break;
    for (const p of items) await request.delete(`/api/pictures/${p.id}`);
  }
}
