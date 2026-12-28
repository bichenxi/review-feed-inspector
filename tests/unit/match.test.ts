import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import expectedJson from "../../fixtures/synthetic/expected.json";
import { buildProductIndex } from "../../lib/feed/index";
import { auditFeeds, calculateCoverageRate } from "../../lib/feed/match";
import { parseProductFeed } from "../../lib/feed/parse-product";
import { parseReviewFeed } from "../../lib/feed/parse-review";
import type { FeedIssue, Product, Review, ScopeConfirmation } from "../../lib/feed/types";

const fixturePath = (...parts: string[]) =>
  resolve(process.cwd(), "fixtures", "synthetic", ...parts);

const confirmedScope: ScopeConfirmation = {
  sameMerchant: true,
  sameMarket: true,
  sameLanguage: true,
};

function runSimpleAudit(
  products: readonly Product[],
  reviews: readonly Review[],
  options?: {
    rowErrors?: readonly FeedIssue[];
    issues?: readonly FeedIssue[];
    scope?: ScopeConfirmation;
  }
) {
  const index = buildProductIndex(products);
  return auditFeeds({
    products,
    index,
    reviews,
    rowErrors: options?.rowErrors ?? [],
    issues: options?.issues ?? [],
    scope: options?.scope ?? confirmedScope,
  });
}

describe("auditFeeds — QA-01 synthetic parity with expected.json", () => {
  it.each(["products.xml", "products.csv", "products.tsv"] as const)(
    "matches fixtures/synthetic/expected.json identically for %s + reviews.xml",
    (productFile) => {
      const productText = readFileSync(fixturePath(productFile), "utf8");
      const reviewText = readFileSync(fixturePath("reviews.xml"), "utf8");

      const prodRes = parseProductFeed(productText);
      const revRes = parseReviewFeed(reviewText);
      const index = buildProductIndex(prodRes.products);

      const audit = auditFeeds({
        products: prodRes.products,
        index,
        reviews: revRes.reviews,
        rowErrors: revRes.rowErrors,
        issues: [...prodRes.issues, ...revRes.issues],
        scope: confirmedScope,
      });

      expect(audit.summary.products).toBe(expectedJson.products);
      expect(audit.summary.reviews).toBe(expectedJson.reviews);
      expect(audit.summary.relations).toBe(expectedJson.relations);
      expect(audit.summary.offerReferences).toBe(expectedJson.offerReferences);

      expect(audit.findings).toHaveLength(expectedJson.findings.length);
      for (let i = 0; i < expectedJson.findings.length; i++) {
        const expected = expectedJson.findings[i]!;
        const actual = audit.findings[i]!;
        expect(actual.reviewId).toBe(expected.reviewId);
        expect(actual.productIndex).toBe(expected.productIndex);
        expect(actual.status).toBe(expected.status);
        expect(actual.candidateOfferIds).toEqual(expected.candidateOfferIds);
        expect(actual.relationSnapshot).toBeDefined();
      }

      // Direct coverage and uncovered products
      expect(audit.summary.directOfferIds).toEqual(["MUG-001"]);
      expect(audit.summary.uncoveredOfferIds).toEqual(["MUG-002"]);
      expect(audit.uncoveredProducts).toEqual([
        {
          offerId: "MUG-002",
          hasCandidates: true,
          candidateStatuses: expect.arrayContaining(["AMBIGUOUS", "BRAND_MPN_CANDIDATE"]),
        },
      ]);

      // Candidate products map populated with scrubbed links
      expect(Object.keys(audit.candidateProducts).sort()).toEqual(["MUG-001", "MUG-002"]);
      expect(audit.candidateProducts["MUG-001"]?.link).toBe("https://example.org/mug?variant=001");

      // Status conservation
      const totalByStatus = Object.values(audit.summary.byStatus).reduce((a, b) => a + b, 0);
      expect(totalByStatus).toBe(audit.findings.length);
      expect(totalByStatus).toBe(audit.summary.relations);

      expect(calculateCoverageRate(audit.summary, audit.issues)).toBeCloseTo(0.5);
    }
  );
});

describe("auditFeeds — QA-03 Offer ID exact, case warning, space-fold, and space-fold collision", () => {
  it("distinguishes exact Offer ID, case-only warning, and case warning + GTIN candidate", () => {
    const products: Product[] = [
      { offerId: "MUG-001", gtins: ["036000291452"] },
    ];
    const reviews: Review[] = [
      {
        reviewId: "R-EXACT",
        relations: [
          {
            reviewId: "R-EXACT",
            productIndex: 0,
            offerIds: ["MUG-001"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-CASE-ONLY",
        relations: [
          {
            reviewId: "R-CASE-ONLY",
            productIndex: 0,
            offerIds: ["mug-001"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-CASE-PLUS-GTIN",
        relations: [
          {
            reviewId: "R-CASE-PLUS-GTIN",
            productIndex: 0,
            offerIds: ["mug-001"],
            gtins: ["00036000291452"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const audit = runSimpleAudit(products, reviews);

    expect(audit.findings[0]?.status).toBe("EXACT_OFFER_ID");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["MUG-001"]);

    expect(audit.findings[1]?.status).toBe("AMBIGUOUS");
    expect(audit.findings[1]?.reasonCodes).toContain("CASE_MISMATCH_WARNING");
    expect(audit.findings[1]?.candidateOfferIds).toEqual(["MUG-001"]);
    expect(audit.findings[1]?.evidence.some((e) => e.transform === "case-warning")).toBe(true);

    // Stronger valid unique GTIN promotes to EXACT_GTIN_CANDIDATE while preserving OFFER_ID_NOT_FOUND & CASE_MISMATCH_WARNING
    expect(audit.findings[2]?.status).toBe("EXACT_GTIN_CANDIDATE");
    expect(audit.findings[2]?.candidateOfferIds).toEqual(["MUG-001"]);
    expect(audit.findings[2]?.reasonCodes).toEqual(
      expect.arrayContaining(["OFFER_ID_NOT_FOUND", "CASE_MISMATCH_WARNING"])
    );
    expect(audit.findings[2]?.evidence.some((e) => e.transform === "case-warning")).toBe(true);
    expect(audit.findings[2]?.evidence.some((e) => e.transform === "gtin-14")).toBe(true);
  });

  it("handles non-colliding space-fold vs space-fold collision", () => {
    const nonCollidingProducts: Product[] = [{ offerId: "MUG 001", gtins: ["036000291452"] }];
    const nonCollidingReviews: Review[] = [
      {
        reviewId: "R-SF-ONLY",
        relations: [
          {
            reviewId: "R-SF-ONLY",
            productIndex: 0,
            offerIds: ["MUG  001"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-SF-GTIN",
        relations: [
          {
            reviewId: "R-SF-GTIN",
            productIndex: 0,
            offerIds: ["MUG  001"],
            gtins: ["036000291452"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const sfAudit = runSimpleAudit(nonCollidingProducts, nonCollidingReviews);
    expect(sfAudit.findings[0]?.status).toBe("AMBIGUOUS");
    expect(sfAudit.findings[0]?.reasonCodes).toContain("SPACE_FOLD_MATCH");
    expect(sfAudit.findings[0]?.evidence.some((e) => e.transform === "space-fold")).toBe(true);

    expect(sfAudit.findings[1]?.status).toBe("EXACT_GTIN_CANDIDATE");
    expect(sfAudit.findings[1]?.reasonCodes).toEqual(
      expect.arrayContaining(["OFFER_ID_NOT_FOUND", "SPACE_FOLD_MATCH"])
    );

    // Space-fold collision: catalog has both "MUG 001" and "MUG   001", review queries "MUG  001"
    const collidingProducts: Product[] = [
      { offerId: "MUG 001", gtins: ["036000291452"] },
      { offerId: "MUG   001", gtins: [] },
    ];
    const collidingReviews: Review[] = [
      {
        reviewId: "R-COLLIDE",
        relations: [
          {
            reviewId: "R-COLLIDE",
            productIndex: 0,
            offerIds: ["MUG  001"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-COLLIDE-GTIN",
        relations: [
          {
            reviewId: "R-COLLIDE-GTIN",
            productIndex: 0,
            offerIds: ["MUG  001"],
            gtins: ["036000291452"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const colAudit = runSimpleAudit(collidingProducts, collidingReviews);
    expect(colAudit.findings[0]?.status).toBe("AMBIGUOUS");
    expect(colAudit.findings[0]?.reasonCodes).toContain("SPACE_FOLD_COLLISION");
    expect(colAudit.findings[0]?.candidateOfferIds).toEqual(["MUG 001", "MUG   001"]);

    // Space-fold collision forces Rank 3 AMBIGUOUS
    expect(colAudit.findings[1]?.status).toBe("AMBIGUOUS");
    expect(colAudit.findings[1]?.reasonCodes).toContain("SPACE_FOLD_COLLISION");
  });
});

describe("auditFeeds — QA-04 multi-product review & multi-offer references", () => {
  const catalog: Product[] = [
    { offerId: "A", gtins: [] },
    { offerId: "B", gtins: [] },
    { offerId: "C", gtins: [], brand: "Fieldworks", mpn: "MPN-C" },
  ];

  it("counts 1 review / 2 relations / 3 offerReferences and gives EXACT_OFFER_ID for [A, B]", () => {
    const reviews: Review[] = [
      {
        reviewId: "R-MP",
        relations: [
          {
            reviewId: "R-MP",
            productIndex: 0,
            offerIds: ["A", "B"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
          {
            reviewId: "R-MP",
            productIndex: 1,
            offerIds: ["C"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const audit = runSimpleAudit(catalog, reviews);
    expect(audit.summary.reviews).toBe(1);
    expect(audit.summary.relations).toBe(2);
    expect(audit.summary.offerReferences).toBe(3);

    expect(audit.findings[0]?.status).toBe("EXACT_OFFER_ID");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["A", "B"]);
    expect(audit.findings[1]?.status).toBe("EXACT_OFFER_ID");
    expect(audit.findings[1]?.candidateOfferIds).toEqual(["C"]);
    expect(audit.summary.directOfferIds).toEqual(["A", "B", "C"]);
  });

  it("marks partial offer mismatch as AMBIGUOUS while retaining matched A, and falls back when all offer refs miss", () => {
    const reviews: Review[] = [
      {
        reviewId: "R-PARTIAL",
        relations: [
          {
            reviewId: "R-PARTIAL",
            productIndex: 0,
            offerIds: ["A", "MISSING"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
          {
            reviewId: "R-PARTIAL",
            productIndex: 1,
            offerIds: ["C"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
          {
            reviewId: "R-PARTIAL",
            productIndex: 2,
            offerIds: ["MISSING-1", "MISSING-2"],
            gtins: [],
            brands: ["Fieldworks"],
            mpns: ["MPN-C"],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const audit = runSimpleAudit(catalog, reviews);
    expect(audit.findings[0]?.status).toBe("AMBIGUOUS");
    expect(audit.findings[0]?.reasonCodes).toContain("PARTIAL_OFFER_ID_MISMATCH");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["A"]);

    expect(audit.findings[1]?.status).toBe("EXACT_OFFER_ID");
    expect(audit.findings[1]?.candidateOfferIds).toEqual(["C"]);

    expect(audit.findings[2]?.status).toBe("BRAND_MPN_CANDIDATE");
    expect(audit.findings[2]?.reasonCodes).toContain("OFFER_ID_NOT_FOUND");
    expect(audit.findings[2]?.candidateOfferIds).toEqual(["C"]);
  });
});

describe("auditFeeds — QA-05 GTIN validation, equivalence & duplicates", () => {
  it("matches 12-digit vs 14-digit GTIN, rejects bad check digit, and marks duplicate GTIN as AMBIGUOUS", () => {
    const products: Product[] = [
      { offerId: "P-14", gtins: ["00036000291452"] },
      { offerId: "P-DUP-1", gtins: ["4006381333931"] },
      { offerId: "P-DUP-2", gtins: ["04006381333931"] },
    ];
    const reviews: Review[] = [
      {
        reviewId: "R-GTIN-OK",
        relations: [
          {
            reviewId: "R-GTIN-OK",
            productIndex: 0,
            offerIds: [],
            gtins: ["036000291452"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-GTIN-BAD",
        relations: [
          {
            reviewId: "R-GTIN-BAD",
            productIndex: 0,
            offerIds: [],
            gtins: ["036000291453"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-GTIN-DUP",
        relations: [
          {
            reviewId: "R-GTIN-DUP",
            productIndex: 0,
            offerIds: [],
            gtins: ["4006381333931"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const audit = runSimpleAudit(products, reviews);
    expect(audit.findings[0]?.status).toBe("EXACT_GTIN_CANDIDATE");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["P-14"]);
    expect(audit.findings[0]?.evidence.some((e) => e.transform === "gtin-14")).toBe(true);

    expect(audit.findings[1]?.status).toBe("UNMATCHED");
    expect(audit.findings[1]?.reasonCodes).toContain("INVALID_GTIN_CHECK_DIGIT");
    expect(audit.findings[1]?.candidateOfferIds).toEqual([]);

    expect(audit.findings[2]?.status).toBe("AMBIGUOUS");
    expect(audit.findings[2]?.reasonCodes).toContain("DUPLICATE_GTIN");
    expect(audit.findings[2]?.candidateOfferIds).toEqual(["P-DUP-1", "P-DUP-2"]);
  });
});

describe("auditFeeds — QA-06 conflict precedence & compatible item_group_id", () => {
  it("reports CONFLICT when exact Offer ID points to A and unique valid GTIN points to B, and keeps EXACT_OFFER_ID with compatible itemGroupId", () => {
    const products: Product[] = [
      { offerId: "A", gtins: ["036000291452"], itemGroupId: "GRP-1" },
      { offerId: "B", gtins: ["4006381333931"], itemGroupId: "GRP-1" },
    ];
    const reviews: Review[] = [
      {
        reviewId: "R-CONFLICT",
        relations: [
          {
            reviewId: "R-CONFLICT",
            productIndex: 0,
            offerIds: ["A"],
            gtins: ["4006381333931"],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-COMPAT-GROUP",
        relations: [
          {
            reviewId: "R-COMPAT-GROUP",
            productIndex: 0,
            offerIds: ["A"],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: ["GRP-1"],
          },
        ],
      },
    ];

    const audit = runSimpleAudit(products, reviews);
    expect(audit.findings[0]?.status).toBe("CONFLICT");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["A", "B"]);

    expect(audit.findings[1]?.status).toBe("EXACT_OFFER_ID");
    expect(audit.findings[1]?.candidateOfferIds).toEqual(["A"]);
  });
});

describe("auditFeeds — QA-07 SKU isolation & Brand+MPN pairing", () => {
  it("never infers SKU from offerId/mpn, rejects incomplete/unpaired Brand+MPN, and marks explicit SKU-only as AMBIGUOUS + WEAK_ONLY", () => {
    const products: Product[] = [
      { offerId: "MUG-001", gtins: [], brand: "Fieldworks", mpn: "MUG-001" },
      { offerId: "MUG-002", gtins: [], sku: "EXPLICIT-SKU-2" },
    ];
    const reviews: Review[] = [
      {
        reviewId: "R-SKU-FAKE",
        relations: [
          {
            reviewId: "R-SKU-FAKE",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: [],
            mpns: [],
            skus: ["MUG-001"],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-INCOMPLETE-BM",
        relations: [
          {
            reviewId: "R-INCOMPLETE-BM",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: ["Fieldworks"],
            mpns: [],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-UNPAIRED-BM",
        relations: [
          {
            reviewId: "R-UNPAIRED-BM",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: ["Fieldworks", "Other"],
            mpns: ["MUG-001", "MPN-2"],
            skus: [],
            itemGroupIds: [],
          },
        ],
      },
      {
        reviewId: "R-SKU-EXPLICIT",
        relations: [
          {
            reviewId: "R-SKU-EXPLICIT",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: [],
            mpns: [],
            skus: ["EXPLICIT-SKU-2"],
            itemGroupIds: [],
          },
        ],
      },
    ];

    const audit = runSimpleAudit(products, reviews);
    expect(audit.findings[0]?.status).toBe("UNMATCHED");

    expect(audit.findings[1]?.status).toBe("UNMATCHED");
    expect(audit.findings[1]?.reasonCodes).toContain("INCOMPLETE_BRAND_MPN");

    expect(audit.findings[2]?.status).toBe("UNMATCHED");
    expect(audit.findings[2]?.reasonCodes).toContain("UNPAIRED_BRAND_MPN");

    expect(audit.findings[3]?.status).toBe("AMBIGUOUS");
    expect(audit.findings[3]?.reasonCodes).toContain("WEAK_ONLY");
    expect(audit.findings[3]?.candidateOfferIds).toEqual(["MUG-002"]);
  });
});

describe("auditFeeds — QA-08 variants, preserved query/locale URLs & parent path", () => {
  it("keeps distinct variants and locales isolated, marks exact URL alone as WEAK_ONLY, and marks parent URL as AMBIGUOUS", () => {
    const products: Product[] = [
      { offerId: "MUG-V1", gtins: [], itemGroupId: "100", link: "https://example.org/en-gb/mug?variant=001" },
      { offerId: "MUG-V2", gtins: [], itemGroupId: "100", link: "https://example.org/en-gb/mug?variant=002" },
      { offerId: "MUG-US", gtins: [], link: "https://example.org/en-us/mug?variant=001" },
    ];
    const reviews: Review[] = [
      {
        reviewId: "R-EXACT-URL",
        relations: [
          {
            reviewId: "R-EXACT-URL",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
            productUrl: "https://example.org/en-gb/mug?variant=001",
          },
        ],
      },
      {
        reviewId: "R-PARENT-URL",
        relations: [
          {
            reviewId: "R-PARENT-URL",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
            productUrl: "https://example.org/en-gb/mug",
          },
        ],
      },
      {
        reviewId: "R-DIFF-QUERY",
        relations: [
          {
            reviewId: "R-DIFF-QUERY",
            productIndex: 0,
            offerIds: [],
            gtins: [],
            brands: [],
            mpns: [],
            skus: [],
            itemGroupIds: [],
            productUrl: "https://example.org/en-gb/mug?variant=999",
          },
        ],
      },
    ];

    const audit = runSimpleAudit(products, reviews);

    expect(audit.findings[0]?.status).toBe("AMBIGUOUS");
    expect(audit.findings[0]?.reasonCodes).toContain("WEAK_ONLY");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["MUG-V1"]);

    expect(audit.findings[1]?.status).toBe("AMBIGUOUS");
    expect(audit.findings[1]?.candidateOfferIds).toEqual(["MUG-V1", "MUG-V2"]);

    expect(audit.findings[2]?.status).toBe("UNMATCHED");
  });
});

describe("auditFeeds — QA-10 INPUT_ERROR, scope checks & zero denominator", () => {
  it("converts locatable rowErrors into INPUT_ERROR findings, enforces scope checks, and returns null percentage on zero/error", () => {
    const products: Product[] = [{ offerId: "MUG-001", gtins: [] }];
    const rowError: FeedIssue = {
      code: "INVALID_XML",
      message: "Unexpected tag under <product>.",
      severity: "error",
      location: { reviewId: "R-ERR", productIndex: 1, line: 12, column: 8, field: "offer_id" },
      nextStep: "Wrap offer_id inside <product_ids><offer_ids>.",
    };

    const auditWithRowError = runSimpleAudit(products, [], {
      rowErrors: [rowError],
      scope: { sameMerchant: false, sameMarket: true, sameLanguage: true },
    });

    expect(auditWithRowError.findings).toHaveLength(1);
    expect(auditWithRowError.findings[0]).toMatchObject({
      reviewId: "R-ERR",
      productIndex: 1,
      status: "INPUT_ERROR",
      severity: "error",
    });
    expect(auditWithRowError.issues.some((i) => i.code === "SCOPE_NOT_CONFIRMED")).toBe(true);
    expect(calculateCoverageRate(auditWithRowError.summary, auditWithRowError.issues)).toBeNull();

    const mixedAudit = runSimpleAudit(products, [], {
      scope: { sameMerchant: true, sameMarket: true, sameLanguage: true, mixedScopeReported: true },
    });
    expect(mixedAudit.issues.some((i) => i.code === "SCOPE_MISMATCH")).toBe(true);
    expect(calculateCoverageRate(mixedAudit.summary, mixedAudit.issues)).toBeNull();

    const zeroProductsAudit = runSimpleAudit([], []);
    expect(calculateCoverageRate(zeroProductsAudit.summary, zeroProductsAudit.issues)).toBeNull();
  });
});

describe("release review: identifiers and structural guards", () => {
  const pair = [
    { offerId: "A", gtins: ["036000291452"] },
    { offerId: "B", gtins: ["4006381333931"] },
  ];
  function review(offerIds: string[], gtins: string[] = []): Review {
    return { reviewId: "R", relations: [{
      reviewId: "R", productIndex: 0, offerIds, gtins,
      brands: [], mpns: [], skus: [], itemGroupIds: [],
    }] };
  }

  it("accepts two GTINs supported by the two explicit offers", () => {
    expect(runSimpleAudit(pair, [review(["A","B"], pair.flatMap(p => p.gtins))])
      .findings[0]?.status).toBe("EXACT_OFFER_ID");
  });
  it("checks folded collisions even for a raw hit", () => {
    expect(runSimpleAudit([...pair,{ offerId:" A ", gtins:[] }], [review(["A"])])
      .findings[0]?.status).toBe("AMBIGUOUS");
  });
  it("preserves arbitrary string keys in candidate details", () => {
    const id = "__proto__";
    expect(runSimpleAudit([{offerId:id,gtins:[]}], [review([id])])
      .candidateProducts[id]?.offerId).toBe(id);
  });
  it.each(['<feed xmlns="urn:wrong">','<feed><version>2.5</version>'])("rejects %s", start => {
    const xml = readFileSync(fixturePath("reviews.xml"), "utf8").replace("<feed>", start);
    expect(parseReviewFeed(xml).issues.some(i => i.severity === "error")).toBe(true);
  });
  it("allows schema ASIN metadata without using it for matching", () => {
    const xml = readFileSync(fixturePath("reviews.xml"), "utf8")
      .replace("<offer_ids>", "<asins><asin>B000000001</asin></asins><offer_ids>");
    expect(parseReviewFeed(xml).rowErrors).toHaveLength(0);
  });
});

it("rejects excessive fan-out instead of dropping candidates", () => {
  const products = Array.from({length:1000}, (_,i)=>({offerId:String(i),gtins:[],itemGroupId:"group"}));
  const relations = Array.from({length:251}, (_,productIndex)=>({
    productIndex,reviewId:"R",offerIds:[],gtins:[],brands:[],mpns:[],skus:[],itemGroupIds:["group"]
  }));
  expect(() => runSimpleAudit(products,[{reviewId:"R",relations}])).toThrow("CANDIDATE_LIMIT_EXCEEDED");
});

it("blocks multiple primary IDs on one product", () => {
  const xml = readFileSync(fixturePath("products.xml"), "utf8").replace("</g:id>", "</g:id><g:id>other</g:id>");
  expect(parseProductFeed(xml).issues.some(i => i.severity === "error")).toBe(true);
});

it("does not silently discard an empty offer reference alongside a valid one", () => {
  const xml = readFileSync(fixturePath("reviews.xml"), "utf8").replace("</offer_ids>", "<offer_id/></offer_ids>");
  expect(parseReviewFeed(xml).rowErrors[0]?.code).toBe("MISSING_REQUIRED_FIELD");
});
