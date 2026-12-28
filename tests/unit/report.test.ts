import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { buildProductIndex } from "../../lib/feed/index";
import { auditFeeds } from "../../lib/feed/match";
import { parseProductFeed } from "../../lib/feed/parse-product";
import { parseReviewFeed } from "../../lib/feed/parse-review";
import { buildCsvReport, buildTextSummary, protectCsvCell } from "../../lib/feed/report";
import type { FeedIssue, Product, Review, ScopeConfirmation } from "../../lib/feed/types";

const fixturePath = (...parts: string[]) =>
  resolve(process.cwd(), "fixtures", "synthetic", ...parts);

const confirmedScope: ScopeConfirmation = {
  sameMerchant: true,
  sameMarket: true,
  sameLanguage: true,
};

const EXPECTED_CSV_HEADERS = [
  "record_type",
  "review_id",
  "product_index",
  "status",
  "severity",
  "reason_codes",
  "source_fields",
  "raw_ids",
  "transforms",
  "candidate_offer_ids",
  "next_step",
];

describe("protectCsvCell — QA-12 formula & numeric injection protection", () => {
  it.each([
    ["=SUM(A1:A2)", "'=SUM(A1:A2)"],
    ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-1+1", "'-1+1"],
    ["@SUM(1+1)", "'@SUM(1+1)"],
    ["\t1+1", "'\t1+1"],
    ["\r1+1", "'\r1+1"],
    ["\n1+1", "'\n1+1"],
    ["  =IMPORTXML()", "'  =IMPORTXML()"],
    ["00123", "'00123"],
    ["9007199254740993", "'9007199254740993"],
    ["123456789012", "'123456789012"],
  ])("prefixes dangerous or numeric-coercible cell %j -> %j", (input, expected) => {
    expect(protectCsvCell(input)).toBe(expected);
  });

  it("leaves safe scalar values unprefixed", () => {
    expect(protectCsvCell("MUG-001")).toBe("MUG-001");
    expect(protectCsvCell("0")).toBe("0");
    expect(protectCsvCell("EXACT_OFFER_ID")).toBe("EXACT_OFFER_ID");
  });
});

describe("buildCsvReport & buildTextSummary — QA-12 round-trip & privacy", () => {
  it("exports exact 11 headers, all synthetic rows, 1-star review, uncovered product, and zero PII leakage", () => {
    const productXml = readFileSync(fixturePath("products.xml"), "utf8");
    const reviewXml = readFileSync(fixturePath("reviews.xml"), "utf8");

    const prodRes = parseProductFeed(productXml);
    const revRes = parseReviewFeed(reviewXml);
    const audit = auditFeeds({
      products: prodRes.products,
      index: buildProductIndex(prodRes.products),
      reviews: revRes.reviews,
      rowErrors: revRes.rowErrors,
      issues: [...prodRes.issues, ...revRes.issues],
      scope: confirmedScope,
    });

    const csv = buildCsvReport(audit);
    const parsed = Papa.parse<Record<string, string>>(csv, {
      header: true,
      dynamicTyping: false,
      skipEmptyLines: true,
    });

    expect(parsed.errors).toEqual([]);
    expect(parsed.meta.fields).toEqual(EXPECTED_CSV_HEADERS);

    const relationRows = parsed.data.filter((r) => r.record_type === "relation");
    const uncoveredRows = parsed.data.filter((r) => r.record_type === "uncovered_product");
    const errorRows = parsed.data.filter((r) => r.record_type === "input_error");

    expect(relationRows).toHaveLength(3);
    expect(uncoveredRows).toHaveLength(1);
    expect(errorRows).toHaveLength(0);

    // 0-based product_index and exact statuses preserved (including 1-star R-002)
    expect(relationRows[0]).toMatchObject({
      record_type: "relation",
      review_id: "R-001",
      product_index: "0",
      status: "EXACT_OFFER_ID",
    });
    expect(JSON.parse(relationRows[0]!.candidate_offer_ids!)).toEqual(["MUG-001"]);

    expect(relationRows[1]).toMatchObject({
      record_type: "relation",
      review_id: "R-002",
      product_index: "0",
      status: "AMBIGUOUS",
    });
    expect(JSON.parse(relationRows[1]!.candidate_offer_ids!)).toEqual(["MUG-001", "MUG-002"]);

    expect(relationRows[2]).toMatchObject({
      record_type: "relation",
      review_id: "R-003",
      product_index: "0",
      status: "BRAND_MPN_CANDIDATE",
    });
    expect(JSON.parse(relationRows[2]!.candidate_offer_ids!)).toEqual(["MUG-002"]);

    expect(uncoveredRows[0]).toMatchObject({
      record_type: "uncovered_product",
      review_id: "",
      product_index: "",
      status: "UNMATCHED",
      severity: "info",
    });
    expect(JSON.parse(uncoveredRows[0]!.raw_ids!)).toEqual(["MUG-002"]);
    expect(JSON.parse(uncoveredRows[0]!.reason_codes!)).toContain("UNCOVERED_WITH_CANDIDATES");

    // Zero leakage of reviewer names, emails, or review text
    for (const sentinel of [
      "Fixture reviewer one",
      "Fixture reviewer two",
      "Fixture reviewer three",
      "Synthetic comment A.",
      "Synthetic comment B.",
      "Synthetic comment C.",
    ]) {
      expect(csv).not.toContain(sentinel);
    }

    const summaryText = buildTextSummary(audit);
    expect(summaryText).toContain("2");
    expect(summaryText).toContain("3");
    expect(summaryText).toContain("'");
    expect(summaryText).toContain("50");
  });

  it("protects scalar formula/0-padded/long-digit review_id, exports input_error rows, and scrubs sensitive URLs", () => {
    const products: Product[] = [
      {
        offerId: "00123",
        gtins: [],
        link: "https://example.org/item?variant=001&token=secret_tok&email=buyer@example.org",
      },
    ];
    const reviews: Review[] = [
      {
        reviewId: "=CMD()",
        relations: [
          {
            reviewId: "=CMD()",
            productIndex: 0,
            offerIds: ["9007199254740993"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
            productUrl:
              "https://example.org/item?variant=001&token=secret_tok&email=buyer@example.org",
          },
        ],
      },
      {
        reviewId: "00999",
        relations: [
          {
            reviewId: "00999",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];
    const issues: FeedIssue[] = [
      {
        code: "DUPLICATE_PRODUCT_ID",
        message: "Duplicate product id.",
        severity: "error",
        location: { row: 2, field: "id" },
        nextStep: "Deduplicate product IDs.",
      },
    ];

    const audit = auditFeeds({
      products,
      index: buildProductIndex(products),
      reviews,
      rowErrors: [],
      issues,
      scope: confirmedScope,
    });

    const csv = buildCsvReport(audit);
    expect(csv).not.toContain("secret_tok");
    expect(csv).not.toContain("buyer@example.org");

    const parsed = Papa.parse<Record<string, string>>(csv, {
      header: true,
      dynamicTyping: false,
      skipEmptyLines: true,
    });
    expect(parsed.errors).toEqual([]);

    const relationRows = parsed.data.filter((r) => r.record_type === "relation");
    expect(relationRows[0]?.review_id).toBe("'=CMD()");
    expect(JSON.parse(relationRows[0]!.raw_ids!)).toEqual(["9007199254740993"]);
    expect(relationRows[1]?.review_id).toBe("'00999");

    const errorRows = parsed.data.filter((r) => r.record_type === "input_error");
    expect(errorRows).toHaveLength(1);
    expect(errorRows[0]).toMatchObject({
      record_type: "input_error",
      status: "INPUT_ERROR",
      severity: "error",
    });
    expect(JSON.parse(errorRows[0]!.reason_codes!)).toEqual(["DUPLICATE_PRODUCT_ID"]);

    // Global error suppresses percentage in summary text
    const summaryWithError = buildTextSummary(audit);
    expect(summaryWithError).not.toMatch(/\d+(\.\d+)?%/);
  });
});

it("redacts emails used as identifiers in report fields", () => {
  const email = "private@example.org";
  const products = [{ offerId: email, gtins: [] }];
  const reviews = parseReviewFeed(readFileSync(fixturePath("reviews.xml"), "utf8")
    .replace("R-001", email).replace("MUG-001", email)).reviews;
  const csv = buildCsvReport(auditFeeds({ products, reviews, index: buildProductIndex(products),
    scope: confirmedScope, issues: [], rowErrors: [] }));
  expect(csv).not.toContain(email);
  expect(csv).toContain("[REDACTED]");
});
