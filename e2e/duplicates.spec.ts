import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { clearAll, post, uniquePng, upload } from "./helpers";

const SAME = "You already have this picture in your gallery. Nothing was added.";
const gone = "That picture is no longer in your gallery. You can add it now.";

test.beforeEach(async ({ request }) => {
  await clearAll(request); // test database only (guarded in playwright.config.ts)
});

async function uploadViaForm(page: Page, file: Buffer, title = "", type = "image/png", name = "x.png") {
  await page.getByTestId("file-input").setInputFiles({ name, mimeType: type, buffer: file });
  await page.getByTestId("title-input").fill(title);
  await page.getByTestId("upload-button").click();
}

test.describe("US-17: no duplicate pictures (API)", () => {
  test("US-17: uploading the same file again returns 409 with exactly { error, code, id } and stores nothing", async ({ request }) => {
    const bytes = uniquePng();
    const id = await upload(request, "Beach", bytes);
    const res = await post(request, bytes, "Another title");
    expect(res.status()).toBe(409);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["code", "error", "id"]);
    expect(body).toEqual({ error: "This picture is already in your gallery.", code: "duplicate", id });
    expect(res.headers()["cache-control"]).toBe("private, no-store");
    const list = (await (await request.get("/api/pictures")).json()) as { items: { id: string; title: string }[] };
    expect(list.items).toHaveLength(1);
    expect(list.items[0].title).toBe("Beach"); // the stored title is untouched
  });

  test("US-17: a different file is still stored", async ({ request }) => {
    await upload(request, "one");
    expect((await post(request, uniquePng(), "two")).status()).toBe(201);
    expect(((await (await request.get("/api/pictures")).json()) as { items: unknown[] }).items).toHaveLength(2);
  });

  test("US-17: after deleting a picture the same file can be uploaded again", async ({ request }) => {
    const bytes = uniquePng();
    const id = await upload(request, "first", bytes);
    expect((await request.delete(`/api/pictures/${id}`)).status()).toBe(204);
    expect((await post(request, bytes, "again")).status()).toBe(201);
  });

  test("US-17: two simultaneous uploads of the same file store exactly one picture", async ({ request }) => {
    const bytes = uniquePng();
    const results = await Promise.all([post(request, bytes, "a"), post(request, bytes, "b")]);
    expect(results.map((r) => r.status()).sort()).toEqual([201, 409]);
    expect(((await (await request.get("/api/pictures")).json()) as { items: unknown[] }).items).toHaveLength(1);
  });

  test("US-17: SVGs that clean up to the same output are duplicates", async ({ request }) => {
    const clean = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3"/></svg>';
    const dirty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><circle cx="5" cy="5" r="3"/></svg>';
    expect((await post(request, Buffer.from(clean), "a", "image/svg+xml")).status()).toBe(201);
    expect((await post(request, Buffer.from(dirty), "b", "image/svg+xml")).status()).toBe(409);
  });

  test("US-17: a blank SVG (only <image> or <foreignObject>) is refused with a clear message, never as a copy of another", async ({ request }) => {
    const hdr = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">';
    const a = `${hdr}<image width="100" height="100" href="data:image/png;base64,AAAA"/></svg>`;
    const b = `${hdr}<image width="100" height="100" href="data:image/png;base64,BBBB"/></svg>`;
    const c = `${hdr}<foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject></svg>`;
    for (const svg of [a, b, c]) {
      const res = await post(request, Buffer.from(svg), "blank", "image/svg+xml");
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("This SVG has nothing the app can display. It may use images or text boxes that are removed for safety.");
    }
    expect(((await (await request.get("/api/pictures")).json()) as { items: unknown[] }).items).toHaveLength(0);
    // a real drawing with the same size is still stored
    const ok = `${hdr}<rect width="50" height="50" fill="#123456"/></svg>`;
    expect((await post(request, Buffer.from(ok), "real", "image/svg+xml")).status()).toBe(201);
  });

  test("US-17: the form shows the blank-SVG message and adds nothing", async ({ page }) => {
    const blank = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><image width="100" height="100" href="data:image/png;base64,AAAA"/></svg>';
    await page.goto("/");
    await uploadViaForm(page, Buffer.from(blank), "x", "image/svg+xml", "blank.svg");
    await expect(page.getByTestId("upload-error")).toContainText("This SVG has nothing the app can display");
    await expect(page.getByTestId("duplicate-notice")).toHaveCount(0);
    await expect(page.getByTestId("empty-state")).toBeVisible();
  });

  test("US-17: GET /api/pictures/{id} returns the metadata, 404 for an unknown id, 400 for a bad id", async ({ request }) => {
    const id = await upload(request, "Meta");
    const ok = await request.get(`/api/pictures/${id}`);
    expect(ok.status()).toBe(200);
    const body = await ok.json();
    expect(Object.keys(body).sort()).toEqual(["createdAt", "id", "mimeType", "sizeBytes", "title"]);
    expect(body).toMatchObject({ id, title: "Meta", mimeType: "image/png" });
    expect(ok.headers()["cache-control"]).toBe("private, no-store");
    expect((await request.get("/api/pictures/11111111-1111-4111-8111-111111111111")).status()).toBe(404);
    expect((await request.get("/api/pictures/nope")).status()).toBe(400);
  });
});

test.describe("US-17: the notice in the upload form", () => {
  test("US-17: shows the plain message, adds nothing, and never uses the words duplicate, rejected, conflict, error or 409", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "Beach", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "Beach");
    const notice = page.getByTestId("duplicate-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("duplicate-message")).toHaveText(SAME);
    await expect(page.getByTestId("picture-card")).toHaveCount(1);
    await expect(page.getByTestId("upload-error")).toHaveText("");
    const text = (await notice.innerText()).toLowerCase();
    for (const word of ["duplicate", "rejected", "conflict", "error", "409"]) expect(text).not.toContain(word);
    // the API's own error text is never displayed
    await expect(page.getByText("This picture is already in your gallery.")).toHaveCount(0);
  });

  test("US-17: a different title says the existing picture keeps its title (also for an untitled upload)", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "Beach", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "Other");
    await expect(page.getByTestId("duplicate-message")).toHaveText("You already have this picture, saved as “Beach”. Nothing was changed.");
    await uploadViaForm(page, bytes, "");
    await expect(page.getByTestId("duplicate-message")).toHaveText("You already have this picture, saved as “Beach”. Nothing was changed.");
    await uploadViaForm(page, bytes, "  Beach  "); // trimmed, so the same title
    await expect(page.getByTestId("duplicate-message")).toHaveText(SAME);
  });

  test("US-17: an untitled stored picture uses the plain message", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "New title");
    await expect(page.getByTestId("duplicate-message")).toHaveText(SAME);
  });

  test("US-17: a stored title is shown as plain text, never as HTML", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "<img src=x onerror=alert(1)>", bytes);
    let dialog = false;
    page.on("dialog", () => (dialog = true));
    await page.goto("/");
    await uploadViaForm(page, bytes, "");
    await expect(page.getByTestId("duplicate-message")).toContainText("<img src=x onerror=alert(1)>");
    expect(dialog).toBe(false);
  });

  test("US-17: the hint under the form says the same picture can only be added once, without technical words", async ({ page }) => {
    await page.goto("/");
    const hint = page.getByText("The same picture can only be added once.");
    await expect(hint).toBeVisible();
    const text = (await hint.innerText()).toLowerCase();
    for (const word of ["similar", "check", "duplicate", "hash"]) expect(text).not.toContain(word);
  });

  test("US-17: Show it is a button of at least 44px", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "x", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "x");
    const box = await page.getByTestId("duplicate-show").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId("duplicate-show")).toHaveText("Show it");
  });

  test("US-17: Show it opens the viewer, and closing it returns focus to Show it", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "Beach", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "Beach");
    await page.getByTestId("duplicate-show").click();
    await expect(page.getByTestId("viewer")).toBeVisible();
    await expect(page.getByTestId("viewer")).toContainText("Beach");
    await expect(page.getByTestId("viewer-close")).toBeFocused();
    await page.getByTestId("viewer-close").click();
    await expect(page.getByTestId("viewer")).toHaveCount(0);
    await expect(page.getByTestId("duplicate-show")).toBeFocused();
    await expect(page.getByTestId("duplicate-notice")).toBeVisible(); // the notice stays
  });

  test("US-17: Show it also works for a picture that is not on a loaded page, and the scroll position is kept", async ({ page, request }) => {
    const oldest = uniquePng();
    await upload(request, "pic-01", oldest);
    for (let i = 2; i <= 26; i++) await upload(request, `pic-${String(i).padStart(2, "0")}`);
    await page.goto("/");
    await expect(page.getByTestId("picture-card")).toHaveCount(24); // first page only
    await expect(page.getByTestId("picture-title").filter({ hasText: "pic-01" })).toHaveCount(0);

    await uploadViaForm(page, oldest, "pic-01");
    await expect(page.getByTestId("duplicate-notice")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 120));
    const before = await page.evaluate(() => window.scrollY);
    await page.getByTestId("duplicate-show").click();
    await expect(page.getByTestId("viewer")).toContainText("pic-01");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("viewer")).toHaveCount(0);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("picture-card")).toHaveCount(24); // nothing was added or reloaded
  });

  test("US-17: if the picture was deleted in the meantime the notice says so and there is no dead end", async ({ page, request }) => {
    const bytes = uniquePng();
    const id = await upload(request, "Soon gone", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "Soon gone");
    await expect(page.getByTestId("duplicate-show")).toBeVisible();
    expect((await request.delete(`/api/pictures/${id}`)).status()).toBe(204);
    await page.getByTestId("duplicate-show").click();
    await expect(page.getByTestId("duplicate-notice")).toHaveAttribute("data-state", "gone");
    await expect(page.getByTestId("duplicate-message")).toHaveText(gone);
    await expect(page.getByTestId("duplicate-show")).toHaveCount(0);
    await expect(page.getByTestId("upload-button")).toBeFocused();
    // the inputs keep their values, so adding it now works
    await page.getByTestId("upload-button").click();
    await expect(page.getByTestId("picture-card")).toHaveCount(1);
  });

  test("US-17: the notice clears when the title or the file changes, and on a new submit", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "x", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "x");
    await expect(page.getByTestId("duplicate-notice")).toBeVisible();
    await page.getByTestId("title-input").fill("y");
    await expect(page.getByTestId("duplicate-notice")).toHaveCount(0);

    await page.getByTestId("upload-button").click();
    await expect(page.getByTestId("duplicate-notice")).toBeVisible();
    await page.getByTestId("file-input").setInputFiles({ name: "z.png", mimeType: "image/png", buffer: uniquePng() });
    await expect(page.getByTestId("duplicate-notice")).toHaveCount(0);
  });

  test("US-17: a successful upload clears the notice and adds the picture", async ({ page, request }) => {
    const bytes = uniquePng();
    await upload(request, "x", bytes);
    await page.goto("/");
    await uploadViaForm(page, bytes, "x");
    await expect(page.getByTestId("duplicate-notice")).toBeVisible();
    await uploadViaForm(page, uniquePng(), "fresh");
    await expect(page.getByTestId("picture-card")).toHaveCount(2);
    await expect(page.getByTestId("duplicate-notice")).toHaveCount(0);
  });
});

test.describe("clean address", () => {
  test("a reload on /?file=...&title=... (a form submit before the page's JavaScript loaded) is cleaned to /", async ({ page }) => {
    await page.goto("/?file=n.png&title=hosttest");
    await expect(page).toHaveURL(/\/$/);
    expect(new URL(page.url()).search).toBe("");
    await expect(page.getByTestId("upload-form")).toBeVisible();
  });

  test("only the form's own fields are cleaned: the address stays clean after a normal upload and reload", async ({ page, request }) => {
    await upload(request, "x");
    await page.goto("/");
    await page.reload();
    expect(new URL(page.url()).search).toBe("");
    await expect(page.getByTestId("picture-card")).toHaveCount(1);
  });
});

test.describe("SEC-09 / SEC-24: headers and the owner page gate", () => {
  test("SEC-09: the gallery page sends the baseline security headers", async ({ request }) => {
    const h = (await request.get("/")).headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("SEC-24: /owner/duplicates is a 404 unless owner tools are switched on", async ({ request }) => {
    test.skip(process.env.E2E_OWNER === "1", "run with the owner flag off");
    const res = await request.get("/owner/duplicates");
    expect(res.status()).toBe(404);
    expect(res.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  });
});

// Owner page: needs OWNER_TOOLS_ENABLED=1 on the test server. Run: E2E_OWNER=1 npx playwright test e2e/duplicates.spec.ts -g "owner page"
test.describe("owner page (US-17)", () => {
  test.skip(process.env.E2E_OWNER !== "1", "needs E2E_OWNER=1");

  function client() {
    const url = process.env.DATABASE_URL ?? "";
    if (!/test/i.test(new URL(url).pathname)) throw new Error("Refusing: not a test database");
    return new pg.Client({ connectionString: url, ssl: false });
  }

  test.afterEach(async ({ request }) => {
    // Restore the rule that a test switched off (SEC-20). The pictures must be deleted first: the unique index cannot be
    // rebuilt while the test's duplicate row exists. This runs on its own connection, before the API cleanup below, so a
    // failing API cleanup cannot leave the test database without the rule.
    const c = client();
    await c.connect();
    try {
      await c.query("DELETE FROM pictures");
      await c.query("CREATE UNIQUE INDEX IF NOT EXISTS pictures_content_hash_key ON pictures (content_hash)");
    } finally {
      await c.end();
    }
    await clearAll(request);
  });

  test("US-17: owner page headers and the empty state", async ({ page, request }) => {
    const res = await request.get("/owner/duplicates");
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h["x-robots-tag"]).toBe("noindex, nofollow");
    // Next sets plain "no-store" itself on dynamic pages and it wins over the config header; "no-store" already forbids any cache.
    expect(h["cache-control"]).toContain("no-store");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    await page.goto("/owner/duplicates");
    await expect(page.getByTestId("owner-banner")).toBeVisible();
    await expect(page.getByTestId("owner-empty")).toBeVisible();
    await expect(page.getByTestId("owner-empty")).toContainText("No exact copies found. You are all set.");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });

  test("US-17: groups of identical pictures can be reviewed and deleted with the confirmation (last copy warned)", async ({ page, request }) => {
    const id = await upload(request, "Original");
    const c = client();
    await c.connect();
    try {
      // Simulate a pre-existing duplicate (the unique index would refuse it): drop the index, copy the row.
      await c.query("DROP INDEX IF EXISTS pictures_content_hash_key");
      await c.query(
        `INSERT INTO pictures (title_enc,title_iv,title_tag,image_enc,image_iv,image_tag,mime_type,size_bytes,encoding,original_size_bytes,stored_size_bytes,key_version,content_hash,hash_key_version)
         SELECT title_enc,title_iv,title_tag,image_enc,image_iv,image_tag,mime_type,size_bytes,encoding,original_size_bytes,stored_size_bytes,key_version,content_hash,hash_key_version FROM pictures WHERE id=$1`,
        [id],
      );
    } finally {
      await c.end();
    }

    await page.goto("/owner/duplicates");
    await expect(page.getByTestId("owner-group")).toHaveCount(1);
    await expect(page.getByTestId("owner-picture")).toHaveCount(2);
    // no titles are shown on this page
    await expect(page.locator("body")).not.toContainText("Original");

    await page.getByTestId("owner-delete").first().click();
    await expect(page.getByTestId("delete-confirm")).toBeVisible();
    await expect(page.getByTestId("owner-delete-last-warning")).toHaveCount(0);
    await page.getByTestId("delete-confirm-button").click();
    await expect(page.getByTestId("owner-picture")).toHaveCount(1);
    await expect(page.getByTestId("owner-group-done")).toBeVisible();

    await page.getByTestId("owner-delete").click();
    await expect(page.getByTestId("owner-delete-last-warning")).toBeVisible();
    await page.getByTestId("delete-cancel").click();
    await expect(page.getByTestId("owner-picture")).toHaveCount(1); // nothing deleted
  });
});

