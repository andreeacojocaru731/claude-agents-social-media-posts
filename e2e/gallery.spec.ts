import { expect, test, type APIRequestContext } from "@playwright/test";

// 1x1 transparent PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const PAGE_SIZE = 24; // DEFAULT_PAGE_SIZE (ADR-0003)

// US-17: identical bytes are refused as "already in your gallery", so every upload needs distinct bytes. Trailing data
// after the PNG's IEND chunk is ignored by browsers, so the picture still renders.
let uploads = 0;
const uniquePng = () => Buffer.concat([PNG, Buffer.from(`unique-${++uploads}-${Date.now()}`)]);

async function upload(request: APIRequestContext, title: string): Promise<string> {
  const res = await request.post("/api/pictures", {
    multipart: { title, file: { name: "dot.png", mimeType: "image/png", buffer: uniquePng() } },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** Sequential uploads so created_at is strictly increasing: title "pic-01" is the oldest. */
async function seed(request: APIRequestContext, n: number): Promise<string[]> {
  const titles: string[] = [];
  for (let i = 1; i <= n; i++) {
    const t = `pic-${String(i).padStart(2, "0")}`;
    await upload(request, t);
    titles.push(t);
  }
  return titles;
}

test.beforeEach(async ({ request }) => {
  // Test database only (DATABASE_URL from .env.test, guarded in playwright.config.ts). Delete until empty.
  for (;;) {
    const { items } = (await (await request.get("/api/pictures?limit=100")).json()) as { items: { id: string }[] };
    if (items.length === 0) break;
    for (const p of items) await request.delete(`/api/pictures/${p.id}`);
  }
});

test.describe("US-2: gallery order and paging", () => {
  test("US-2: shows newest first across the Load more button", async ({ page, request }) => {
    const total = PAGE_SIZE + 3;
    const oldestFirst = await seed(request, total);
    const newestFirst = [...oldestFirst].reverse();

    await page.goto("/");
    await expect(page.getByTestId("gallery").getByTestId("picture-title")).toHaveText(newestFirst.slice(0, PAGE_SIZE));
    await expect(page.getByTestId("gallery-more")).toHaveCount(0);

    await page.getByTestId("load-more").click();
    await expect(page.getByTestId("gallery-more").getByTestId("picture-title")).toHaveText(newestFirst.slice(PAGE_SIZE));
    // whole page, in DOM order, is strictly newest first with no duplicates
    await expect(page.getByTestId("picture-title")).toHaveText(newestFirst);
    // last page reached: the button is gone
    await expect(page.getByTestId("load-more")).toHaveCount(0);
  });

  test("US-2: no Load more button when everything fits on one page", async ({ page, request }) => {
    await seed(request, 3);
    await page.goto("/");
    await expect(page.getByTestId("picture-card")).toHaveCount(3);
    await expect(page.getByTestId("load-more")).toHaveCount(0);
  });

  test("US-2: the API pages with limit and cursor, newest first, without duplicates", async ({ request }) => {
    const oldestFirst = await seed(request, 5);
    const newestFirst = [...oldestFirst].reverse();
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string = `/api/pictures?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const res = await request.get(url);
      expect(res.status()).toBe(200);
      const body = (await res.json()) as { items: { title: string }[]; nextCursor: string | null };
      expect(body.items.length).toBeLessThanOrEqual(2);
      seen.push(...body.items.map((i) => i.title));
      cursor = body.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual(newestFirst);
  });

  test("US-2: invalid limit or cursor returns 400 with a generic error", async ({ request }) => {
    for (const q of ["limit=0", "limit=101", "limit=abc", "cursor=AAAA", "cursor=bad%20cursor"]) {
      const res = await request.get(`/api/pictures?${q}`);
      expect(res.status(), q).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request." });
    }
  });

  test("US-2: shows load-more-error when loading more fails, and recovers on retry", async ({ page, request }) => {
    await seed(request, PAGE_SIZE + 1);
    await page.goto("/");
    await expect(page.getByTestId("picture-card")).toHaveCount(PAGE_SIZE);

    const failing = (url: URL) => url.pathname === "/api/pictures" && url.searchParams.has("cursor");
    await page.route(failing, (route) => route.fulfill({ status: 500, json: { error: "Could not load pictures." } }));
    await page.getByTestId("load-more").click();
    await expect(page.getByTestId("load-more-error")).toBeVisible();
    await expect(page.getByTestId("picture-card")).toHaveCount(PAGE_SIZE);
    await expect(page.getByTestId("load-more")).toBeEnabled();

    await page.unroute(failing);
    await page.getByTestId("load-more").click();
    await expect(page.getByTestId("load-more-error")).toHaveCount(0);
    await expect(page.getByTestId("picture-card")).toHaveCount(PAGE_SIZE + 1);
    await expect(page.getByTestId("picture-title").first()).toHaveText(`pic-${PAGE_SIZE + 1}`);
    await expect(page.getByTestId("picture-title").last()).toHaveText("pic-01");
  });

  test("US-2: gallery-loading skeleton is the Suspense fallback streamed with the page", async ({ request }) => {
    // The fallback is part of the initial streamed HTML (replaced when the gallery resolves),
    // so checking the raw HTML is deterministic; no timing tricks are needed.
    const html = await (await request.get("/")).text();
    expect(html).toContain('data-testid="gallery-loading"');
    expect(html).toContain("Loading pictures");
  });

  test("US-2: skeleton is replaced by the gallery once loaded", async ({ page, request }) => {
    await seed(request, 1);
    await page.goto("/");
    await expect(page.getByTestId("picture-card")).toHaveCount(1);
    await expect(page.getByTestId("gallery-loading")).toHaveCount(0);
  });
});

test.describe("US-2/US-3: viewer and delete", () => {
  test("US-2: open a picture in the viewer and close it with the button and Escape", async ({ page, request }) => {
    await seed(request, 1);
    await page.goto("/");
    await page.getByTestId("open-picture").click();
    await expect(page.getByTestId("viewer")).toBeVisible();
    await page.getByTestId("viewer-close").click();
    await expect(page.getByTestId("viewer")).toHaveCount(0);
    await expect(page.getByTestId("open-picture")).toBeFocused();

    await page.getByTestId("open-picture").click();
    await expect(page.getByTestId("viewer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("viewer")).toHaveCount(0);
  });

  test("US-2: untitled pictures show 'Untitled'", async ({ page, request }) => {
    await upload(request, "");
    await page.goto("/");
    await expect(page.getByTestId("picture-title")).toHaveText("Untitled");
  });

  test("US-3: shows delete-error and keeps the picture when delete fails", async ({ page, request }) => {
    await seed(request, 1);
    await page.goto("/");
    await page.route(/\/api\/pictures\/[0-9a-f-]{36}$/, (route) =>
      route.request().method() === "DELETE"
        ? route.fulfill({ status: 500, json: { error: "Could not delete the picture." } })
        : route.continue(),
    );
    await page.getByTestId("delete-button").click();
    await page.getByTestId("delete-confirm-button").click();
    await expect(page.getByTestId("delete-error")).toBeVisible();
    await expect(page.getByTestId("picture-card")).toHaveCount(1);
  });

  test("US-3: deleting a picture added by Load more removes it from the page", async ({ page, request }) => {
    await seed(request, PAGE_SIZE + 2);
    await page.goto("/");
    await page.getByTestId("load-more").click();
    const more = page.getByTestId("gallery-more").getByTestId("picture-card");
    await expect(more).toHaveCount(2);
    await more.first().getByTestId("delete-button").click();
    await page.getByTestId("delete-confirm-button").click();
    await expect(more).toHaveCount(1);
    await expect(page.getByTestId("picture-card")).toHaveCount(PAGE_SIZE + 1);
  });
});

test.describe("US-7: confirm before deleting", () => {
  test("US-7: pressing Delete asks first and names the picture; nothing is deleted yet", async ({ page, request }) => {
    await upload(request, "Holiday");
    await page.goto("/");
    await page.getByTestId("delete-button").click();
    const confirm = page.getByTestId("delete-confirm");
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("Holiday");
    await expect(page.getByTestId("picture-card")).toHaveCount(1);
    expect(((await (await request.get("/api/pictures")).json()) as { items: unknown[] }).items).toHaveLength(1);
  });

  test("US-7: Cancel, Escape and clicking outside keep the picture and return focus to Delete", async ({ page, request }) => {
    await upload(request, "Keep me");
    await page.goto("/");
    const del = page.getByTestId("delete-button");
    const confirm = page.getByTestId("delete-confirm");

    await del.click();
    await page.getByTestId("delete-cancel").click();
    await expect(confirm).toHaveCount(0);
    await expect(del).toBeFocused();

    await del.click();
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(del).toBeFocused();

    await del.click();
    await page.mouse.click(5, 5); // backdrop
    await expect(confirm).toHaveCount(0);
    await expect(del).toBeFocused();

    await expect(page.getByTestId("picture-card")).toHaveCount(1);
  });

  test("US-7: confirming deletes the picture, and it stays gone after reload", async ({ page, request }) => {
    await upload(request, "Bye");
    await page.goto("/");
    await page.getByTestId("delete-button").click();
    await page.getByTestId("delete-confirm-button").click();
    await expect(page.getByTestId("empty-state")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("empty-state")).toBeVisible();
  });

  test("US-7: keyboard only: focus starts on Cancel and stays inside the confirmation", async ({ page, request }) => {
    await upload(request, "Keys");
    await page.goto("/");
    await page.getByTestId("delete-button").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("delete-cancel")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("delete-confirm-button")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("delete-cancel")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("delete-confirm-button")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("empty-state")).toBeVisible();
  });

  test("US-7: confirmation buttons are at least 44px", async ({ page, request }) => {
    await upload(request, "Big buttons");
    await page.goto("/");
    await page.getByTestId("delete-button").click();
    for (const id of ["delete-cancel", "delete-confirm-button"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe("US-9: distinguishable pictures", () => {
  test("US-9: untitled pictures have unique accessible names and show a date", async ({ page, request }) => {
    await upload(request, "");
    await upload(request, "");
    await upload(request, "");
    await page.goto("/");
    const names = await page.getByTestId("open-picture").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
    for (const n of names) expect(n).toMatch(/^Open Untitled picture, added \d{1,2} \w{3} \d{4}, \d{2}:\d{2}:\d{2} UTC, number \d+$/);
    const deletes = await page.getByTestId("delete-button").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(new Set(deletes).size).toBe(3);
    await expect(page.getByTestId("picture-title")).toHaveText(["Untitled", "Untitled", "Untitled"]);
    await expect(page.getByTestId("picture-date")).toHaveCount(3);
  });

  test("US-9: a titled picture shows its title and date, and the viewer shows both", async ({ page, request }) => {
    await upload(request, "Beach");
    await page.goto("/");
    await expect(page.getByTestId("picture-title")).toHaveText("Beach");
    await expect(page.getByTestId("picture-date")).toContainText("UTC");
    await page.getByTestId("open-picture").click();
    await expect(page.getByTestId("viewer")).toContainText("Beach");
    await expect(page.getByTestId("viewer-date")).toContainText("UTC");
  });
});

test("US-8: the page does not claim pictures are safe, private or protected", async ({ page }) => {
  await page.goto("/");
  const text = (await page.locator("body").innerText()).toLowerCase();
  for (const word of ["safe", "private", "protected", "secure"]) expect(text).not.toContain(word);
  await expect(page.getByText("stored encrypted in the database")).toBeVisible();
});

// US-13: SVGs in the grid at a sensible size
const svgs = {
  "with width and height": '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 64 32"><rect width="64" height="32" fill="#6366f1"/></svg>',
  "without width and height": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#6366f1"/></svg>',
  "with a very large declared size": '<svg xmlns="http://www.w3.org/2000/svg" width="10000" height="10000" viewBox="0 0 100 100"><rect width="100" height="100" fill="#6366f1"/></svg>',
};

test.describe("US-13: SVG display in the gallery", () => {
  for (const [name, svg] of Object.entries(svgs)) {
    test(`US-2: shows an SVG at a sensible size (${name})`, async ({ page, request }) => {
      const res = await request.post("/api/pictures", {
        multipart: { title: name, file: { name: "x.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) } },
      });
      expect(res.status()).toBe(201);
      await page.goto("/");
      const tile = page.getByTestId("open-picture");
      const img = tile.locator("img");
      await expect(img).toHaveCount(1);
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
      const t = await tile.boundingBox();
      const i = await img.boundingBox();
      expect(i?.width ?? 0).toBeGreaterThan(20);
      expect(i?.height ?? 0).toBeGreaterThan(20);
      expect(i!.width).toBeLessThanOrEqual(t!.width + 1); // within the tile
      expect(i!.height).toBeLessThanOrEqual(t!.width + 1); // square tile, not stretched
      expect(Math.abs(i!.width - i!.height)).toBeLessThanOrEqual(1);
    });
  }
});

test.describe("SEC: caching and indexing headers (ADR-0003)", () => {
  test("US-4: image response is private, no-store and nosniff", async ({ request }) => {
    const id = await upload(request, "cache");
    const res = await request.get(`/api/pictures/${id}/image`);
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h["cache-control"]).toBe("private, no-store");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-type"]).toBe("image/png");
  });

  test("US-2: list response is private, no-store", async ({ request }) => {
    const res = await request.get("/api/pictures");
    expect(res.headers()["cache-control"]).toBe("private, no-store");
  });

  test("US-4: a deleted picture is gone immediately (404 on image)", async ({ request }) => {
    const id = await upload(request, "gone");
    expect((await request.delete(`/api/pictures/${id}`)).status()).toBe(204);
    expect((await request.get(`/api/pictures/${id}/image`)).status()).toBe(404);
  });

  for (const path of ["/", "/api/pictures"]) {
    test(`US-2: X-Robots-Tag is "noindex, nofollow" on ${path}`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    });
  }

  test("US-2: the gallery page has a noindex meta tag", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /nofollow/);
  });

  test("US-2: robots.txt disallows / and /api/", async ({ request }) => {
    const body = await (await request.get("/robots.txt")).text();
    expect(body).toMatch(/Disallow:\s*\/\s*$/m);
    expect(body).toMatch(/Disallow:\s*\/api\//);
  });
});
