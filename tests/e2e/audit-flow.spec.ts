import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import Papa from "papaparse";

async function confirmScope(page: import("@playwright/test").Page) {
  await page.getByLabel(/Same merchant/i).check();
  await page.getByLabel(/Same market/i).check();
  await page.getByLabel(/Same language/i).check();
}

test.describe("M3 full audit flow, CSV round-trip, privacy & accessibility", () => {
  test("displays exact homepage copy without development preview badge", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByText("Compare two files locally to find mismatched Offer IDs, GTINs and variants.")
    ).toBeVisible();
    await expect(
      page.getByText("Structural checks only. Full XSD validation is not included.")
    ).toBeVisible();
    await expect(page.getByText("Development preview")).toHaveCount(0);
  });

  test("runs full local audit, tests scope/tabs/search/accordion/CSV download/copy/back/reset with zero network or storage leaks", async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => {
      let copied = "";
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            copied = text;
            (window as unknown as { __copiedSummary?: string }).__copiedSummary = copied;
          },
        },
        configurable: true,
      });
    });

    await page.goto("/", { waitUntil: "networkidle" });

    const externalRequests: string[] = [];
    context.on("request", (request) => {
      const url = new URL(request.url());
      if (
        request.method() !== "GET" ||
        url.origin !== "http://127.0.0.1:4173" ||
        !url.pathname.startsWith("/_next/static/") ||
        url.search ||
        url.href.includes("Fixture") ||
        url.href.includes("Synthetic")
      ) {
        externalRequests.push(request.url());
      }
    });

    const productInput = page.locator('input[aria-label="Product feed"]');
    const reviewInput = page.locator('input[aria-label="Product reviews XML"]');

    await productInput.setInputFiles("fixtures/synthetic/products.xml");
    await reviewInput.setInputFiles("fixtures/synthetic/reviews.xml");

    const productRegion = page.getByRole("region", { name: "Product feed" });
    const reviewsRegion = page.getByRole("region", { name: "Product reviews XML" });

    await expect(productRegion.getByRole("status")).toContainText("RSS 2.0");
    await expect(productRegion).toContainText("MUG-001");
    await expect(reviewsRegion.getByRole("status")).toContainText("Reviews XML 2.5");

    const runButton = page.getByRole("button", { name: "Run comparison" });
    await expect(runButton).toBeDisabled();

    // Confirm scope, then verify mixed-scope option blocks comparison
    await confirmScope(page);
    await expect(runButton).toBeEnabled();

    const mixedCheckbox = page.getByLabel(/Mixed markets or languages/i);
    await mixedCheckbox.check();
    await expect(runButton).toBeDisabled();
    await expect(page.getByText(/split/i)).toBeVisible();
    await mixedCheckbox.uncheck();
    await expect(runButton).toBeEnabled();

    await runButton.click();

    // Results summary & denominators
    const resultsRegion = page.getByRole("region", { name: /Audit results/i });
    await expect(resultsRegion).toBeVisible();
    await expect(resultsRegion).toContainText("50%");
    await expect(resultsRegion).toContainText("MUG-001");

    // Layout overflow check on results view (both 375px and 1280px projects)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);

    // Single expanded row detail by default; expanding another collapses the previous
    const detailToggles = resultsRegion.getByRole("button", { name: /Details|Inspect/i });
    await expect(detailToggles).toHaveCount(3);
    await expect(resultsRegion.locator('button[aria-expanded="true"]')).toHaveCount(1);
    await detailToggles.nth(1).click();
    await expect(resultsRegion.locator('button[aria-expanded="true"]')).toHaveCount(1);
    await expect(detailToggles.nth(1)).toHaveAttribute("aria-expanded", "true");
    await expect(detailToggles.nth(0)).toHaveAttribute("aria-expanded", "false");

    // Grouped tabs
    await page.getByRole("tab", { name: /Direct/i }).click();
    await expect(resultsRegion).toContainText("R-001");
    await expect(resultsRegion).not.toContainText("R-002");

    await page.getByRole("tab", { name: /Single Candidate/i }).click();
    await expect(resultsRegion).toContainText("R-003");
    await expect(resultsRegion).toContainText("MUG-002");

    await page.getByRole("tab", { name: /Ambiguous & Conflicts/i }).click();
    await expect(resultsRegion).toContainText("R-002");

    await page.getByRole("tab", { name: /Unmatched/i }).click();
    await page.getByRole("tab", { name: /Input Errors/i }).click();

    await page.getByRole("tab", { name: /Product Coverage/i }).click();
    await expect(resultsRegion).toContainText("MUG-002");

    // Switch back to All findings and test search
    await page.getByRole("tab", { name: /All/i }).click();
    const searchInput = page.getByRole("searchbox", { name: /Search/i });
    await searchInput.fill("R-002");
    await expect(resultsRegion).toContainText("R-002");
    await expect(resultsRegion).not.toContainText("R-001");
    await searchInput.fill("");

    // Real CSV download & round-trip parse (full export ignores filters)
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download CSV" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("review-feed-audit.csv");
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const csvText = readFileSync(downloadedPath!, "utf8");

    const parsedCsv = Papa.parse<Record<string, string>>(csvText, {
      header: true,
      dynamicTyping: false,
      skipEmptyLines: true,
    });
    expect(parsedCsv.errors).toEqual([]);
    const relationRows = parsedCsv.data.filter((r) => r.record_type === "relation");
    const uncoveredRows = parsedCsv.data.filter((r) => r.record_type === "uncovered_product");
    expect(relationRows).toHaveLength(3);
    expect(relationRows.map((r) => [r.review_id, r.status])).toEqual([
      ["R-001", "EXACT_OFFER_ID"],
      ["R-002", "AMBIGUOUS"],
      ["R-003", "BRAND_MPN_CANDIDATE"],
    ]);
    expect(uncoveredRows).toHaveLength(1);
    expect(JSON.parse(uncoveredRows[0]!.raw_ids!)).toEqual(["MUG-002"]);

    for (const sentinel of [
      "Fixture reviewer",
      "Synthetic comment",
      "products.xml",
      "reviews.xml",
    ]) {
      expect(csvText).not.toContain(sentinel);
    }

    // Copy summary
    await page.getByRole("button", { name: "Copy summary" }).click();
    await expect(page.getByText(/Copied/i)).toBeVisible();
    const copied = await page.evaluate(
      () => (window as unknown as { __copiedSummary?: string }).__copiedSummary ?? ""
    );
    expect(copied).toContain("3 relations");
    expect(copied).not.toMatch(/MUG-00|R-00/);

    // Back to files preserves prepared inputs
    await page.getByRole("button", { name: "Back to files" }).click();
    await expect(productRegion.getByRole("status")).toContainText("RSS 2.0");
    await expect(reviewsRegion.getByRole("status")).toContainText("Reviews XML 2.5");

    // Reset all clears everything
    await page.getByRole("button", { name: "Reset all" }).click();
    await expect(page.locator('input[type="file"]')).toHaveCount(2);

    // Zero storage & network leaks
    const storageCounts = await page.evaluate(async () => {
      const dbs = typeof indexedDB?.databases === "function" ? await indexedDB.databases() : [];
      return {
        local: localStorage.length,
        session: sessionStorage.length,
        idb: dbs.length,
      };
    });
    expect(storageCounts).toEqual({ local: 0, session: 0, idb: 0 });
    expect(externalRequests).toEqual([]);
  });

  test("CSV and TSV product feeds produce identical audit counts as RSS XML", async ({ page }) => {
    for (const [file, label] of [
      ["fixtures/synthetic/products.csv", "CSV"],
      ["fixtures/synthetic/products.tsv", "TSV"],
    ] as const) {
      await page.goto("/");
      await page.locator('input[aria-label="Product feed"]').setInputFiles(file);
      await page
        .locator('input[aria-label="Product reviews XML"]')
        .setInputFiles("fixtures/synthetic/reviews.xml");

      await expect(page.getByRole("region", { name: "Product feed" }).getByRole("status")).toContainText(
        label
      );
      await confirmScope(page);
      await page.getByRole("button", { name: "Run comparison" }).click();
      const resultsRegion = page.getByRole("region", { name: /Audit results/i });
      await expect(resultsRegion).toContainText("50%");
      await expect(resultsRegion).toContainText("R-001");
      await expect(resultsRegion).toContainText("R-002");
      await expect(resultsRegion).toContainText("R-003");
    }
  });

  test("sample path runs the same engine and switching to local clears both sides", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Try sample files" }).click();

    await expect(page.getByRole("region", { name: "Product feed" }).getByRole("status")).toContainText(
      "RSS 2.0"
    );
    await expect(
      page.getByRole("region", { name: "Product reviews XML" }).getByRole("status")
    ).toContainText("Reviews XML 2.5");

    await confirmScope(page);
    await page.getByRole("button", { name: "Run comparison" }).click();
    const resultsRegion = page.getByRole("region", { name: /Audit results/i });
    await expect(resultsRegion).toContainText("50%");
    await expect(resultsRegion).toContainText("R-003");

    await page.getByRole("button", { name: "Back to files" }).click();

    // Selecting a local file while in sample mode must clear BOTH sides
    await page.getByRole("button", { name: "Clear samples" }).first().click();
    await expect(page.locator('input[type="file"]')).toHaveCount(2);
  });

  test("isolates per-slot errors (2.4 read-only) and supports repeat-selecting the same file", async ({
    page,
  }) => {
    await page.goto("/");
    const productInput = page.locator('input[aria-label="Product feed"]');
    const reviewInput = page.locator('input[aria-label="Product reviews XML"]');
    const productRegion = page.getByRole("region", { name: "Product feed" });
    const reviewsRegion = page.getByRole("region", { name: "Product reviews XML" });

    // Load product first
    await productInput.setInputFiles("fixtures/synthetic/products.xml");
    await expect(productRegion.getByRole("status")).toContainText("RSS 2.0");

    // Load 2.4 XML into reviews slot -> blocks Run comparison while product slot stays prepared
    await reviewInput.setInputFiles("fixtures/synthetic/m1-negatives/reviews-2.4.xml");
    await expect(reviewsRegion.getByRole("status")).toContainText("2.4");
    await confirmScope(page);
    await expect(page.getByRole("button", { name: "Run comparison" })).toBeDisabled();

    // Clear only reviews slot -> product slot stays prepared
    await reviewsRegion.getByRole("button", { name: "Clear file" }).click();
    await expect(productRegion.getByRole("status")).toContainText("RSS 2.0");

    // Clear and repeat-select exact same product file twice
    await productRegion.getByRole("button", { name: "Clear file" }).click();
    await productInput.setInputFiles("fixtures/synthetic/products.xml");
    await expect(productRegion.getByRole("status")).toContainText("RSS 2.0");
    await productRegion.getByRole("button", { name: "Clear file" }).click();
    await productInput.setInputFiles("fixtures/synthetic/products.xml");
    await expect(productRegion.getByRole("status")).toContainText("RSS 2.0");
  });
});

test("production-shaped opt-in reports only sample metadata and actual download",async({page,baseURL})=>{
  const host="https://rfi.xianguangai.com",events:unknown[]=[];
  await page.route(host+"/**",async route=>{
    const req=route.request();
    if(new URL(req.url()).pathname==="/api/metrics"){
      expect(req.method()).toBe("POST");
      expect(req.headers().cookie).toBeUndefined();
      expect(req.headers().referer).toBeUndefined();
      events.push(req.postDataJSON());
      await route.fulfill({status:204});
    }else{
      const response=await route.fetch({url:new URL(req.url().slice(host.length),baseURL!).href});
      await route.fulfill({response});
    }
  });
  await page.goto(host+"/");
  const consent=page.getByLabel(/Share anonymous feature-use counts/i);
  await expect(consent).toBeVisible();await expect(consent).not.toBeChecked();
  await page.getByRole("button",{name:"Try sample files"}).click();
  await confirmScope(page);
  await expect(page.getByRole("button",{name:"Run comparison"})).toBeEnabled();
  expect(events).toHaveLength(0);
  await page.getByRole("button",{name:"Reset all"}).click();
  await consent.check();
  await page.getByRole("button",{name:"Try sample files"}).click();
  await confirmScope(page);
  await page.getByRole("button",{name:"Run comparison"}).click();
  await expect(page.getByRole("region",{name:/Audit results/i})).toBeVisible();
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Download CSV"}).click();
  const file=await download;expect(file.suggestedFilename()).toBe("review-feed-audit.csv");
  await expect.poll(()=>events.length).toBe(5);
  expect(events).toEqual(expect.arrayContaining(["tool_open","input_ready","audit_start","audit_complete","report_download"].map(event=>({source:"demo",event}))));
  expect(JSON.stringify(events)).not.toMatch(/MUG-|R-001|filename|merchant/i);
  await consent.uncheck();
  await page.getByRole("button",{name:"Back to files"}).click();
  await page.getByRole("button",{name:"Run comparison"}).click();
  await expect(page.getByRole("region",{name:/Audit results/i})).toBeVisible();
  expect(events).toHaveLength(5);
});
