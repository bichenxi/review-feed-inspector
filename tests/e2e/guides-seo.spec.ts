import { expect, test } from "@playwright/test";

const ROUTES = [
  "/",
  "/privacy/",
  "/guides/product-review-id-mismatch/",
  "/guides/google-product-review-feed-2-5/",
  "/guides/missing-product-id/",
] as const;

test.describe("M4 guides, privacy, preview SEO & scale responsiveness", () => {
  test("serves all 5 routes with 200, unique titles, descriptions, single H1, noindex, zero overflow & internal links", async ({
    page,
  }) => {
    const titles: string[] = [];

    for (const route of ROUTES) {
      const response = await page.goto(route);
      expect(response?.status()).toBe(200);

      const title = await page.title();
      expect(title.trim().length).toBeGreaterThan(0);
      titles.push(title);

      const description = await page
        .locator('meta[name="description"]')
        .getAttribute("content");
      expect(description?.trim().length ?? 0).toBeGreaterThan(10);

      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /noindex.*nofollow|nofollow.*noindex/i
      );

      const noHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      );
      expect(noHorizontalOverflow).toBe(true);
    }

    expect(new Set(titles).size).toBe(ROUTES.length);

    // Verify internal links from homepage to guides and privacy
    await page.goto("/");
    for (const href of [
      "/privacy/",
      "/guides/product-review-id-mismatch/",
      "/guides/google-product-review-feed-2-5/",
      "/guides/missing-product-id/",
    ]) {
      await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
    }
  });

  test("guide & privacy pages contain required diagnostic references and external spec links", async ({
    page,
  }) => {
    await page.goto("/guides/product-review-id-mismatch/");
    await expect(page.locator("main")).toContainText("MUG-001");
    await expect(page.locator("main")).toContainText("MUG-002");

    await page.goto("/guides/google-product-review-feed-2-5/");
    await expect(page.locator("main")).toContainText(/Offer ID/i);
    await expect(page.locator("main")).toContainText(/GTIN/i);
    await expect(
      page.locator('a[href="https://developers.google.com/product-review-feeds/schema/"]')
    ).toBeVisible();

    await page.goto("/guides/missing-product-id/");
    await expect(page.locator("main")).toContainText("missing/invalid product_id");
    await expect(page.locator("main")).toContainText("STRONG_IDS_NOT_PRESENT");
    await expect(
      page.locator('a[href="https://support.google.com/merchants/answer/14620978"]')
    ).toBeVisible();

    await page.goto("/privacy/");
    await expect(page.locator("main")).toContainText(/browser/i);
    await expect(page.locator("main")).toContainText(/CSV/i);
    await expect(page.locator("main")).toContainText(/apostrophe|'/i);
    await expect(page.locator("main")).toContainText(/revokeObjectURL|Download/i);
    await expect(page.locator("main")).toContainText(/analytics/i);
    await expect(page.locator("body")).toContainText(/Independent tool/i);
  });

  test("serves robots.txt Disallow: / in preview build and 404 for nonexistent paths", async ({
    request,
  }) => {
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain("Disallow: /");

    const notFoundRes = await request.get("/nonexistent-path-check/");
    expect(notFoundRes.status()).toBe(404);
  });

  test("paginates 250 synthetic findings cleanly without DOM bloat or layout overflow", async ({
    page,
  }) => {
    const csvRows = ["id,brand,mpn"];
    const reviewParts = [
      '<?xml version="1.0" encoding="UTF-8"?><feed><version>2.5</version><reviews>',
    ];
    for (let i = 1; i <= 250; i++) {
      const id = `SKU-${String(i).padStart(4, "0")}`;
      csvRows.push(`${id},Fieldworks,MPN-${i}`);
      reviewParts.push(
        `<review><review_id>R-${i}</review_id><products><product><product_ids><offer_ids><offer_id>${id}</offer_id></offer_ids></product_ids></product></products></review>`
      );
    }
    reviewParts.push("</reviews></feed>");

    await page.goto("/");
    await page.locator('input[aria-label="Product feed"]').setInputFiles({
      name: "scale-products.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csvRows.join("\n")),
    });
    await page.locator('input[aria-label="Product reviews XML"]').setInputFiles({
      name: "scale-reviews.xml",
      mimeType: "application/xml",
      buffer: Buffer.from(reviewParts.join("")),
    });

    await expect(page.getByRole("region", { name: "Product feed" }).getByRole("status")).toContainText(
      "250"
    );
    await expect(
      page.getByRole("region", { name: "Product reviews XML" }).getByRole("status")
    ).toContainText("250");

    await page.getByLabel(/Same merchant/i).check();
    await page.getByLabel(/Same market/i).check();
    await page.getByLabel(/Same language/i).check();
    await page.getByRole("button", { name: "Run comparison" }).click();

    const resultsRegion = page.getByRole("region", { name: /Audit results/i });
    await expect(resultsRegion).toContainText("Page 1 of 5 (250 findings)");
    // Bounded DOM: <= 50 data rows (+ at most 1 expanded detail row)
    const rowCount = await resultsRegion.locator("tbody tr").count();
    expect(rowCount).toBeLessThanOrEqual(51);

    await resultsRegion.getByRole("button", { name: "Next" }).click();
    await expect(resultsRegion).toContainText("Page 2 of 5 (250 findings)");
    await expect(resultsRegion).toContainText("R-51");

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
  });
});
