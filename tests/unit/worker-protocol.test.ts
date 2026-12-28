import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Papa from "papaparse";
import { describe, expect, it, vi } from "vitest";
import {
  downloadAuditCsv,
  prepareSlot,
  queryAuditSession,
  runAuditSession,
} from "../../lib/feed/worker-session";
import type { ScopeConfirmation } from "../../lib/feed/types";

const fixturePath = (...parts: string[]) =>
  resolve(process.cwd(), "fixtures", "synthetic", ...parts);

const confirmedScope: ScopeConfirmation = {
  sameMerchant: true,
  sameMarket: true,
  sameLanguage: true,
};

describe("worker-session — prepareSlot", () => {
  it("prepares product and reviews blobs in a single read with safe summaries and zero PII leakage", async () => {
    const productXml = readFileSync(fixturePath("products.xml"), "utf8");
    const reviewXml = readFileSync(fixturePath("reviews.xml"), "utf8");

    const prodBlob = new Blob([productXml], { type: "application/xml" });
    const revBlob = new Blob([reviewXml], { type: "application/xml" });

    const prodRead = vi.spyOn(prodBlob, "arrayBuffer");
    const revRead = vi.spyOn(revBlob, "arrayBuffer");

    const prodPrep = await prepareSlot("product", prodBlob, "local");
    const revPrep = await prepareSlot("reviews", revBlob, "local");

    expect(prodRead).toHaveBeenCalledTimes(1);
    expect(revRead).toHaveBeenCalledTimes(1);

    expect(prodPrep.ok).toBe(true);
    expect(prodPrep.slot).toBe("product");
    expect(prodPrep.summary).toMatchObject({
      slot: "product",
      ok: true,
      format: "rss_xml",
      recordCount: 2,
      missingIdCount: 0,
      duplicateIdCount: 0,
      previewOfferIds: ["MUG-001", "MUG-002"],
      readOnlyWarning: false,
    });

    expect(revPrep.ok).toBe(true);
    expect(revPrep.slot).toBe("reviews");
    expect(revPrep.summary).toMatchObject({
      slot: "reviews",
      ok: true,
      format: "reviews_xml_2_5",
      recordCount: 3,
      relationCount: 3,
      offerReferenceCount: 1,
      readOnlyWarning: false,
    });

    const serialized = JSON.stringify({ prodPrep, revPrep });
    for (const sentinel of [
      "Fixture reviewer one",
      "Fixture reviewer two",
      "Fixture reviewer three",
      "Synthetic comment A.",
      "Synthetic comment B.",
      "Synthetic comment C.",
    ]) {
      expect(serialized).not.toContain(sentinel);
    }
  });

  it("marks 2.4 XML as read-only blocked and rejects unsafe DOCTYPE without leaking text", async () => {
    const legacyXml = readFileSync(fixturePath("m1-negatives", "reviews-2.4.xml"), "utf8");
    const legacyPrep = await prepareSlot("reviews", new Blob([legacyXml]), "local");
    expect(legacyPrep.ok).toBe(false);
    expect(legacyPrep.summary.readOnlyWarning).toBe(true);
    expect(legacyPrep.summary.format).toBe("reviews_xml_2_4");
    expect(legacyPrep.issues.some((i) => i.code === "LEGACY_2_4_READ_ONLY")).toBe(true);

    const unsafePrep = await prepareSlot(
      "product",
      new Blob(['<!DOCTYPE rss><rss><channel><item><g:id>SECRET-TXT</g:id></item></channel></rss>']),
      "local"
    );
    expect(unsafePrep.ok).toBe(false);
    expect(unsafePrep.issues.some((i) => i.code === "UNSAFE_XML")).toBe(true);
    expect(JSON.stringify(unsafePrep)).not.toContain("SECRET-TXT");
  });
});

describe("worker-session — runAuditSession, queryAuditSession & downloadAuditCsv", () => {
  it("runs full audit, paginates/filters/searches via queryAuditSession, and builds unfiltered CSV Blob", async () => {
    const prodPrep = await prepareSlot(
      "product",
      new Blob([readFileSync(fixturePath("products.xml"), "utf8")]),
      "sample"
    );
    const revPrep = await prepareSlot(
      "reviews",
      new Blob([readFileSync(fixturePath("reviews.xml"), "utf8")]),
      "sample"
    );

    expect(prodPrep.parsedProduct).toBeDefined();
    expect(revPrep.parsedReviews).toBeDefined();

    const runRes = runAuditSession({
      product: prodPrep.parsedProduct!,
      reviews: revPrep.parsedReviews!,
      scope: confirmedScope,
      pageSize: 2,
    });

    expect(runRes.ok).toBe(true);
    expect(runRes.readOnly24).toBe(false);
    expect(runRes.summary).toMatchObject({
      products: 2,
      reviews: 3,
      relations: 3,
      offerReferences: 1,
      directOfferIds: ["MUG-001"],
      uncoveredOfferIds: ["MUG-002"],
    });
    expect(runRes.page).toMatchObject({
      page: 1,
      pageSize: 2,
      total: 3,
      totalPages: 2,
    });
    expect(runRes.page?.items).toHaveLength(2);
    expect(Object.keys(runRes.candidateProducts)).toContain("MUG-001");
    expect(runRes.uncoveredProducts).toHaveLength(1);

    // Query page 2
    const page2 = queryAuditSession(runRes.session!, { page: 2, pageSize: 2 });
    expect(page2.page.items).toHaveLength(1);
    expect(page2.page.items[0]?.reviewId).toBe("R-003");

    // Filter by grouped tab
    const direct = queryAuditSession(runRes.session!, { group: "direct" });
    expect(direct.page.total).toBe(1);
    expect(direct.page.items[0]?.reviewId).toBe("R-001");

    const singleCandidate = queryAuditSession(runRes.session!, { group: "single_candidate" });
    expect(singleCandidate.page.total).toBe(1);
    expect(singleCandidate.page.items[0]?.reviewId).toBe("R-003");

    const ambiguousConflict = queryAuditSession(runRes.session!, { group: "ambiguous_conflict" });
    expect(ambiguousConflict.page.total).toBe(1);
    expect(ambiguousConflict.page.items[0]?.reviewId).toBe("R-002");

    // Filter by sourceField & search
    const bySource = queryAuditSession(runRes.session!, { sourceField: "brand" });
    expect(bySource.page.items.map((f) => f.reviewId)).toEqual(["R-003"]);

    const bySearch = queryAuditSession(runRes.session!, { search: "mug-002" });
    expect(bySearch.page.items.map((f) => f.reviewId)).toEqual(["R-002", "R-003"]);

    // Full CSV Blob ignores prior UI filter
    const csvBlob = downloadAuditCsv(runRes.session!);
    expect(csvBlob.type).toContain("text/csv");
    const csvText = await csvBlob.text();
    const parsedCsv = Papa.parse<Record<string, string>>(csvText, {
      header: true,
      dynamicTyping: false,
      skipEmptyLines: true,
    });
    expect(parsedCsv.data.filter((r) => r.record_type === "relation")).toHaveLength(3);
    expect(parsedCsv.data.filter((r) => r.record_type === "uncovered_product")).toHaveLength(1);
  });

  it("blocks unconfirmed scope, mixed scope, and 2.4 read-only reviews", async () => {
    const prodPrep = await prepareSlot(
      "product",
      new Blob([readFileSync(fixturePath("products.xml"), "utf8")]),
      "local"
    );
    const revPrep = await prepareSlot(
      "reviews",
      new Blob([readFileSync(fixturePath("reviews.xml"), "utf8")]),
      "local"
    );

    const unconfirmed = runAuditSession({
      product: prodPrep.parsedProduct!,
      reviews: revPrep.parsedReviews!,
      scope: { sameMerchant: false, sameMarket: true, sameLanguage: true },
    });
    expect(unconfirmed.ok).toBe(false);
    expect(unconfirmed.issues.some((i) => i.code === "SCOPE_NOT_CONFIRMED")).toBe(true);

    const mixed = runAuditSession({
      product: prodPrep.parsedProduct!,
      reviews: revPrep.parsedReviews!,
      scope: {
        sameMerchant: true,
        sameMarket: true,
        sameLanguage: true,
        mixedScopeReported: true,
      },
    });
    expect(mixed.ok).toBe(false);
    expect(mixed.issues.some((i) => i.code === "SCOPE_MISMATCH")).toBe(true);

    const legacyPrep = await prepareSlot(
      "reviews",
      new Blob([readFileSync(fixturePath("m1-negatives", "reviews-2.4.xml"), "utf8")]),
      "local"
    );
    const legacyRun = runAuditSession({
      product: prodPrep.parsedProduct!,
      reviews: legacyPrep.parsedReviews!,
      scope: confirmedScope,
    });
    expect(legacyRun.ok).toBe(false);
    expect(legacyRun.readOnly24).toBe(true);
  });
});
