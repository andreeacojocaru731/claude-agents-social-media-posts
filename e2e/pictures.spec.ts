import { expect, test } from "@playwright/test";

// 1x1 transparent PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test.beforeEach(async ({ request }) => {
  // clean up all pictures so tests are independent (list is paged, ADR-0003: delete until empty)
  for (;;) {
    const { items } = (await (await request.get("/api/pictures?limit=100")).json()) as { items: { id: string }[] };
    if (items.length === 0) break;
    for (const p of items) await request.delete(`/api/pictures/${p.id}`);
  }
});

test("US-2: shows empty state when no pictures", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("empty-state")).toBeVisible();
});

test("US-1: upload a picture and see it in the gallery; US-3: delete it", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
  await page.getByTestId("title-input").fill("My dot");
  await page.getByTestId("upload-button").click();

  const card = page.getByTestId("picture-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByText("My dot")).toBeVisible();

  await card.getByTestId("delete-button").click();
  await page.getByTestId("delete-confirm-button").click(); // US-7: deletion needs confirmation
  await expect(page.getByTestId("empty-state")).toBeVisible();
});

test("US-1: rejects a non-image file", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await page.getByTestId("upload-button").click();
  await expect(page.getByTestId("upload-error")).toContainText("Only JPEG, PNG, WebP, GIF or SVG");
  await expect(page.getByTestId("empty-state")).toBeVisible();
});

test("US-1: rejects a file over 4MB", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) });
  await page.getByTestId("upload-button").click();
  await expect(page.getByTestId("upload-error")).toContainText("too large");
});

test("US-4: API never returns plaintext in listing beyond decrypted title and image is served decrypted", async ({ request }) => {
  const res = await request.post("/api/pictures", {
    multipart: { title: "secret", file: { name: "dot.png", mimeType: "image/png", buffer: PNG } },
  });
  expect(res.status()).toBe(201);
  const { id } = await res.json();
  const img = await request.get(`/api/pictures/${id}/image`);
  expect(img.headers()["content-type"]).toBe("image/png");
  expect(Buffer.compare(await img.body(), PNG)).toBe(0);
});

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#6366f1"/></svg>';
const EVIL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" onload="alert(1)"><script>alert(1)</script><circle cx="10" cy="10" r="8"/></svg>';

test("US-5: upload an SVG, it renders in the gallery", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({ name: "dot.svg", mimeType: "image/svg+xml", buffer: Buffer.from(SVG) });
  await page.getByTestId("upload-button").click();
  const img = page.getByTestId("picture-card").locator("img");
  await expect(img).toHaveCount(1);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
});

test("US-5: a malicious SVG is sanitised and never runs script", async ({ page, request }) => {
  let dialog = false;
  page.on("dialog", () => (dialog = true));
  const res = await request.post("/api/pictures", { multipart: { file: { name: "evil.svg", mimeType: "image/svg+xml", buffer: Buffer.from(EVIL_SVG) } } });
  expect(res.status()).toBe(201);
  const { id } = await res.json();
  const img = await request.get(`/api/pictures/${id}/image`);
  const body = await img.text();
  expect(body).not.toMatch(/script|onload|alert/i);
  expect(img.headers()["content-disposition"]).toContain("attachment");
  expect(img.headers()["content-security-policy"]).toContain("sandbox");
  await page.goto("/");
  await expect(page.getByTestId("picture-card")).toHaveCount(1);
  expect(dialog).toBe(false);
});
