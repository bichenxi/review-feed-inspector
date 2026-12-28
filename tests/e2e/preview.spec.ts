import { test, expect } from "@playwright/test";

test("preview is noindex and both samples pass in real workers", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Review Feed Matcher");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const sample = page.getByRole("button", { name: "Try sample files" });
  await expect(sample).toBeEnabled();
  await sample.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Product feed" }).getByRole("status")).toContainText("RSS 2.0");
  await expect(page.getByRole("region", { name: "Product reviews XML" }).getByRole("status")).toContainText("Reviews XML 2.5");
  await page.getByRole("button", { name: "Reset all" }).click();
  await expect(page.locator('input[type="file"]')).toHaveCount(2);
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
});

test("rejects DTD, clears, accepts a replacement and keeps inputs local", async ({ page, context }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const requests: string[] = [];
  context.on("request", request => {
    const url = new URL(request.url());
    // The browser may load static worker chunks on first use.
    if (request.method() !== "GET" || url.origin !== "http://127.0.0.1:4173" ||
        !url.pathname.startsWith("/_next/static/") || url.search || url.href.includes("private")) {
      requests.push(request.url());
    }
  });
  const input = page.locator('input[aria-label="Product feed"]');
  const file = { name: "private-test.xml", mimeType: "application/xml",
    buffer: Buffer.from('<!DOCTYPE feed><feed>https://private.invalid/</feed>') };
  await input.setInputFiles(file);
  const productRegion = page.getByRole("region", { name: "Product feed" });
  await expect(productRegion.getByRole("status")).toContainText("DTD");
  await expect(page.getByText("private-test.xml")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear file" }).click();
  await input.setInputFiles("fixtures/synthetic/products.csv");
  await expect(productRegion.getByRole("status")).toContainText("CSV");
  await page.getByRole("button", { name: "Reset all" }).click();
  await expect(productRegion.getByRole("status")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("cancel while the worker is loading, then reselect the same file", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Try sample files" })).toBeEnabled();
  const pattern = "**/_next/static/**/turbopack-worker-*.js";
  const paused = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  // Hold the first worker script so cancellation never races a tiny file read.
  await page.route(pattern, async route => {
    paused.resolve();
    await resume.promise;
    await route.continue();
  }, { times: 1 });
  const input = page.locator('input[aria-label="Product reviews XML"]');
  const file = "fixtures/synthetic/reviews.xml";
  await input.setInputFiles(file);
  try {
    await paused.promise;
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(input).toBeVisible();
  } finally {
    resume.resolve();
  }
  await input.setInputFiles(file);
  await expect(page.getByRole("region", { name: "Product reviews XML" }).getByRole("status")).toContainText("Reviews XML 2.5");
});
