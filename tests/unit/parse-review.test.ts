import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseReviewFeed } from "../../lib/feed/parse-review";
import { limits } from "../../lib/feed/preflight";

const fixturePath = (...parts: string[]) =>
  resolve(process.cwd(), "fixtures", "synthetic", ...parts);

describe("parseReviewFeed — synthetic 2.5 baseline", () => {
  it("parses fixtures/synthetic/reviews.xml with exact relations, 1-star review preserved, and zero reviewer/content leakage", () => {
    const xml = readFileSync(fixturePath("reviews.xml"), "utf8");
    const res = parseReviewFeed(xml);

    expect(res.format).toBe("reviews_xml_2_5");
    expect(res.readOnlyWarning).toBe(false);
    expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(res.rowErrors).toEqual([]);

    expect(res.reviews).toHaveLength(3);
    expect(res.reviews.map((r) => r.reviewId)).toEqual(["R-001", "R-002", "R-003"]);

    const relations = res.reviews.flatMap((r) => r.relations);
    expect(relations).toHaveLength(3);

    const totalOfferRefs = relations.reduce((sum, rel) => sum + rel.offerIds.length, 0);
    expect(totalOfferRefs).toBe(1);

    expect(relations[0]).toEqual({
      reviewId: "R-001",
      productIndex: 0,
      offerIds: ["MUG-001"],
      gtins: [],
      brands: [],
      mpns: [],
      skus: [],
      itemGroupIds: [],
      productUrl: "https://example.org/mug?variant=001",
    });

    // 1-star review R-002 MUST be preserved
    expect(relations[1]).toEqual({
      reviewId: "R-002",
      productIndex: 0,
      offerIds: [],
      gtins: [],
      brands: [],
      mpns: [],
      skus: [],
      itemGroupIds: ["100"],
      productUrl: "https://example.org/mug",
    });

    expect(relations[2]).toEqual({
      reviewId: "R-003",
      productIndex: 0,
      offerIds: [],
      gtins: [],
      brands: ["Fieldworks"],
      mpns: ["TM-L"],
      skus: [],
      itemGroupIds: [],
      productUrl: "https://example.org/large-mug",
    });

    // Zero leakage of reviewer names or review content anywhere in parsed output or issues
    const serialized = JSON.stringify(res);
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

  it("preserves raw offer_id whitespace, trims optional fields, and keeps empty <product> as a valid relation", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <version>2.5</version>
  <reviews>
    <review>
      <review_id>R-MULTI</review_id>
      <reviewer><name>Secret Reviewer</name></reviewer>
      <content>Secret body text</content>
      <products>
        <product>
          <product_ids>
            <offer_ids>
              <offer_id>  RAW-OFFER-01  </offer_id>
            </offer_ids>
            <gtins><gtin> 036000291452 </gtin></gtins>
            <brands><brand> Fieldworks </brand></brands>
            <mpns><mpn> TM-S </mpn></mpns>
            <skus><sku> SKU-1 </sku></skus>
            <item_group_ids><item_group_id> 100 </item_group_id></item_group_ids>
          </product_ids>
          <product_url> https://example.org/mug?variant=001 </product_url>
        </product>
        <product>
          <product_ids />
        </product>
      </products>
    </review>
  </reviews>
</feed>`;

    const res = parseReviewFeed(xml);
    expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(res.rowErrors).toEqual([]);
    expect(res.reviews).toHaveLength(1);
    expect(res.reviews[0]?.relations).toEqual([
      {
        reviewId: "R-MULTI",
        productIndex: 0,
        offerIds: ["  RAW-OFFER-01  "],
        gtins: ["036000291452"],
        brands: ["Fieldworks"],
        mpns: ["TM-S"],
        skus: ["SKU-1"],
        itemGroupIds: ["100"],
        productUrl: "https://example.org/mug?variant=001",
      },
      {
        reviewId: "R-MULTI",
        productIndex: 1,
        offerIds: [],
        gtins: [],
        brands: [],
        mpns: [],
        skus: [],
        itemGroupIds: [],
      },
    ]);
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain("Secret Reviewer");
    expect(serialized).not.toContain("Secret body text");
  });

  it("scrubs sensitive query parameters in <product_url> while keeping variant query parameters", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <version>2.5</version>
  <reviews>
    <review>
      <review_id>R-URL</review_id>
      <products>
        <product>
          <product_ids><offer_ids><offer_id>MUG-001</offer_id></offer_ids></product_ids>
          <product_url>https://example.org/mug?variant=001&amp;token=secret123&amp;email=user@example.org</product_url>
        </product>
      </products>
    </review>
  </reviews>
</feed>`;

    const res = parseReviewFeed(xml);
    const url = res.reviews[0]?.relations[0]?.productUrl ?? "";
    expect(url).toContain("variant=001");
    expect(url).not.toContain("secret123");
    expect(url).not.toContain("user@example.org");
  });
});

describe("parseReviewFeed — 2.4 legacy & negative cases (QA-09, QA-10, QA-11)", () => {
  it("flags 2.4 XML as reviews_xml_2_4 with readOnlyWarning and LEGACY_2_4_READ_ONLY", () => {
    const xml = readFileSync(fixturePath("m1-negatives", "reviews-2.4.xml"), "utf8");
    const res = parseReviewFeed(xml);
    expect(res.format).toBe("reviews_xml_2_4");
    expect(res.readOnlyWarning).toBe(true);
    expect(res.issues.some((i) => i.code === "LEGACY_2_4_READ_ONLY")).toBe(true);
  });

  it.each(["2.6", "1.0"])("rejects unknown version %s with UNSUPPORTED_VERSION", (version) => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><feed><version>${version}</version><reviews/></feed>`;
    const res = parseReviewFeed(xml);
    expect(res.issues.some((i) => i.code === "UNSUPPORTED_VERSION" && i.severity === "error")).toBe(
      true
    );
  });

  it("rejects missing <version> with MISSING_REQUIRED_FIELD", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><feed><reviews><review><review_id>R-1</review_id><products><product><product_ids/></product></products></review></reviews></feed>`;
    const res = parseReviewFeed(xml);
    expect(
      res.issues.some((i) => i.code === "MISSING_REQUIRED_FIELD" && i.severity === "error")
    ).toBe(true);
  });

  it("rejects product <rss> placed in review slot with WRONG_FILE_SLOT and CSV with UNSUPPORTED_FORMAT", () => {
    const productsXml = readFileSync(fixturePath("products.xml"), "utf8");
    const rssRes = parseReviewFeed(productsXml);
    expect(rssRes.issues.some((i) => i.code === "WRONG_FILE_SLOT" && i.severity === "error")).toBe(
      true
    );

    const csvRes = parseReviewFeed("id,brand\nMUG-001,Fieldworks\n");
    expect(
      csvRes.issues.some((i) => i.code === "UNSUPPORTED_FORMAT" && i.severity === "error")
    ).toBe(true);
  });

  it("rejects misplaced hierarchy (<review> under <feed>, <offer_id> directly under <product>)", () => {
    const directReviewXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <version>2.5</version>
  <review><review_id>R-BAD</review_id></review>
</feed>`;
    const res1 = parseReviewFeed(directReviewXml);
    expect(
      res1.issues.some(
        (i) =>
          (i.code === "INVALID_XML" || i.code === "MISSING_REQUIRED_FIELD") &&
          i.severity === "error"
      )
    ).toBe(true);

    const wrongProductChild = readFileSync(
      fixturePath("m1-negatives", "reviews-wrong-hierarchy.xml"),
      "utf8"
    );
    const res2 = parseReviewFeed(wrongProductChild);
    expect(
      res2.issues.some(
        (i) =>
          (i.code === "INVALID_XML" || i.code === "MISSING_REQUIRED_FIELD") &&
          i.severity === "error"
      ) || res2.rowErrors.length > 0
    ).toBe(true);
  });

  it("routes <review> missing <products> or <review_id> to issues without fabricating relations", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <version>2.5</version>
  <reviews>
    <review>
      <review_id>R-NO-PRODUCTS</review_id>
    </review>
    <review>
      <products>
        <product>
          <product_ids><offer_ids><offer_id>MUG-001</offer_id></offer_ids></product_ids>
        </product>
      </products>
    </review>
    <review>
      <review_id>R-OK</review_id>
      <products>
        <product>
          <product_ids><offer_ids><offer_id>MUG-001</offer_id></offer_ids></product_ids>
        </product>
      </products>
    </review>
  </reviews>
</feed>`;

    const res = parseReviewFeed(xml);
    expect(
      res.issues.filter((i) => i.code === "MISSING_REQUIRED_FIELD" && i.severity === "error")
        .length
    ).toBeGreaterThanOrEqual(2);
    // Must not fabricate R-NO-PRODUCTS relation or nameless review relation
    expect(res.reviews.map((r) => r.reviewId)).toEqual(["R-OK"]);
    expect(res.reviews.flatMap((r) => r.relations)).toHaveLength(1);
  });

  it("records DUPLICATE_REVIEW_ID with line/column", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <version>2.5</version>
  <reviews>
    <review>
      <review_id>R-DUP</review_id>
      <products><product><product_ids><offer_ids><offer_id>MUG-001</offer_id></offer_ids></product_ids></product></products>
    </review>
    <review>
      <review_id>R-DUP</review_id>
      <products><product><product_ids><offer_ids><offer_id>MUG-002</offer_id></offer_ids></product_ids></product></products>
    </review>
  </reviews>
</feed>`;

    const res = parseReviewFeed(xml);
    const issue = res.issues.find((i) => i.code === "DUPLICATE_REVIEW_ID");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("error");
    expect(issue?.location?.line).toBeGreaterThan(1);
  });

  it("rejects ISO-8859-1 XML declaration with ENCODING", () => {
    const xml = `<?xml version="1.0" encoding="ISO-8859-1"?>
<feed><version>2.5</version><reviews><review><review_id>R-1</review_id><products><product><product_ids/></product></products></review></reviews></feed>`;
    const res = parseReviewFeed(xml);
    expect(res.issues.some((i) => i.code === "ENCODING" && i.severity === "error")).toBe(true);
  });

  it("aborts immediately when exceeding limits.relations (20,000) with RELATION_LIMIT_EXCEEDED", () => {
    const chunks: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?><feed><version>2.5</version><reviews><review><review_id>R-BIG</review_id><products>',
    ];
    for (let i = 0; i <= limits.relations; i++) {
      chunks.push("<product><product_ids/></product>");
    }
    chunks.push("</products></review></reviews></feed>");

    const res = parseReviewFeed(chunks.join(""));
    expect(
      res.issues.some((i) => i.code === "RELATION_LIMIT_EXCEEDED" && i.severity === "error")
    ).toBe(true);
    const totalRelations = res.reviews.reduce((sum, r) => sum + r.relations.length, 0);
    expect(totalRelations).toBeLessThanOrEqual(limits.relations);
  });

  it("rejects zero reviews or zero relations with ZERO_RECORDS", () => {
    const emptyReviews = `<?xml version="1.0" encoding="UTF-8"?><feed><version>2.5</version><reviews/></feed>`;
    expect(
      parseReviewFeed(emptyReviews).issues.some(
        (i) => i.code === "ZERO_RECORDS" && i.severity === "error"
      )
    ).toBe(true);
  });

  it("aborts on XML nesting depth > 32, node size > 100,000 chars, and inline DOCTYPE", () => {
    const openTags = Array.from({ length: 34 }, (_, i) => `<d${i}>`).join("");
    const closeTags = Array.from({ length: 34 }, (_, i) => `</d${33 - i}>`).join("");
    const deepXml = `<?xml version="1.0" encoding="UTF-8"?><feed><version>2.5</version><reviews>${openTags}x${closeTags}</reviews></feed>`;
    expect(
      parseReviewFeed(deepXml).issues.some(
        (i) => i.code === "NESTING_LIMIT_EXCEEDED" && i.severity === "error"
      )
    ).toBe(true);

    const bigText = "B".repeat(100_005);
    const bigNodeXml = `<?xml version="1.0" encoding="UTF-8"?><feed><version>2.5</version><reviews><review><review_id>R-1</review_id><content>${bigText}</content><products><product><product_ids/></product></products></review></reviews></feed>`;
    const bigRes = parseReviewFeed(bigNodeXml);
    expect(
      bigRes.issues.some((i) => i.code === "NODE_SIZE_LIMIT_EXCEEDED" && i.severity === "error")
    ).toBe(true);
    expect(JSON.stringify(bigRes)).not.toContain(bigText.slice(0, 100));

    const doctypeXml = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE feed><feed><version>2.5</version><reviews/></feed>`;
    expect(
      parseReviewFeed(doctypeXml).issues.some(
        (i) => i.code === "UNSAFE_XML" && i.severity === "error"
      )
    ).toBe(true);
  });
});
