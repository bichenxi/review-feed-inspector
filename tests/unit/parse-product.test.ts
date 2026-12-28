import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseProductFeed } from "../../lib/feed/parse-product";
import { limits, readAndDecodeUtf8 } from "../../lib/feed/preflight";
import type { Product } from "../../lib/feed/types";

const fixturePath = (...parts: string[]) =>
  resolve(process.cwd(), "fixtures", "synthetic", ...parts);

const expectedSyntheticProducts: Product[] = [
  {
    offerId: "MUG-001",
    gtins: [],
    brand: "Fieldworks",
    mpn: "TM-S",
    itemGroupId: "100",
    link: "https://example.org/mug?variant=001",
  },
  {
    offerId: "MUG-002",
    gtins: [],
    brand: "Fieldworks",
    mpn: "TM-L",
    itemGroupId: "100",
    link: "https://example.org/mug?variant=002",
  },
];

describe("parseProductFeed — synthetic baseline & format parity", () => {
  it("projects identical Product[] from products.xml, products.csv, and products.tsv", () => {
    const xml = readFileSync(fixturePath("products.xml"), "utf8");
    const csv = readFileSync(fixturePath("products.csv"), "utf8");
    const tsv = readFileSync(fixturePath("products.tsv"), "utf8");

    const xmlRes = parseProductFeed(xml);
    const csvRes = parseProductFeed(csv);
    const tsvRes = parseProductFeed(tsv);

    expect(xmlRes.format).toBe("rss_xml");
    expect(csvRes.format).toBe("csv");
    expect(tsvRes.format).toBe("tsv");

    expect(xmlRes.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(csvRes.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(tsvRes.issues.filter((i) => i.severity === "error")).toEqual([]);

    expect(xmlRes.products).toEqual(expectedSyntheticProducts);
    expect(csvRes.products).toEqual(expectedSyntheticProducts);
    expect(tsvRes.products).toEqual(expectedSyntheticProducts);

    expect(xmlRes.missingFieldCounts.id).toBe(0);
    expect(xmlRes.duplicateIdCount).toBe(0);
    expect(xmlRes.previewOfferIds).toEqual(["MUG-001", "MUG-002"]);
  });
});

describe("parseProductFeed — RSS 2.0 XML namespace & field semantics", () => {
  it("supports arbitrary namespace prefixes, default xmlns, ordered multi-gtin, sku, and link fallback while ignoring title", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:ns0="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <ns0:id>  RAW-SPACED-01  </ns0:id>
      <ns0:title>Ignored Secret Title</ns0:title>
      <ns0:gtin> 036000291452 </ns0:gtin>
      <ns0:gtin></ns0:gtin>
      <ns0:gtin>00036000291452</ns0:gtin>
      <ns0:brand>  Fieldworks  </ns0:brand>
      <ns0:mpn>   </ns0:mpn>
      <ns0:sku>  SKU-01 </ns0:sku>
      <ns0:item_group_id> GRP-1 </ns0:item_group_id>
      <link> https://example.org/fallback-link </link>
    </item>
    <item xmlns="http://base.google.com/ns/1.0">
      <id>DEFAULT-NS-02</id>
      <link>https://example.org/ns-link</link>
    </item>
  </channel>
</rss>`;

    const res = parseProductFeed(xml);
    expect(res.format).toBe("rss_xml");
    expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(res.products).toEqual([
      {
        offerId: "  RAW-SPACED-01  ",
        gtins: ["036000291452", "00036000291452"],
        brand: "Fieldworks",
        sku: "SKU-01",
        itemGroupId: "GRP-1",
        link: "https://example.org/fallback-link",
      },
      {
        offerId: "DEFAULT-NS-02",
        gtins: [],
        link: "https://example.org/ns-link",
      },
    ]);
    expect(JSON.stringify(res)).not.toContain("Ignored Secret Title");
  });

  it("prefers namespaced g:link over unnamespaced RSS link when both exist", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <g:id>MUG-001</g:id>
      <link>https://example.org/plain</link>
      <g:link>https://example.org/namespaced</g:link>
    </item>
  </channel>
</rss>`;
    const res = parseProductFeed(xml);
    expect(res.products[0]?.link).toBe("https://example.org/namespaced");
  });
});

describe("parseProductFeed — CSV & TSV edge cases (QA-02)", () => {
  it("handles UTF-8 BOM, CRLF, embedded commas/newlines, escaped quotes, 001, >2^53 IDs, raw whitespace, and extra columns", async () => {
    const csvBytes =
      "\ufeffid,title,brand,mpn,gtin,sku,item_group_id,link\r\n" +
      '001,"Mug, ""Small""\nTrail Edition",  Fieldworks  ,  TM-S  , 036000291452 ,  SKU-1 , 100 , https://example.org/1\r\n' +
      '9007199254740993,"Long ID, safe",Fieldworks,"   ",,,"",""\r\n' +
      '" MUG-001 ",Ignored,,TM-X,,,,\r\n' +
      "MUG-001,Ignored,,TM-Y,,,,\r\n";

    const decoded = await readAndDecodeUtf8(new Blob([csvBytes]));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    const res = parseProductFeed(decoded.text);
    expect(res.format).toBe("csv");
    expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(res.duplicateIdCount).toBe(0);
    expect(res.products).toEqual([
      {
        offerId: "001",
        gtins: ["036000291452"],
        brand: "Fieldworks",
        mpn: "TM-S",
        sku: "SKU-1",
        itemGroupId: "100",
        link: "https://example.org/1",
      },
      {
        offerId: "9007199254740993",
        gtins: [],
        brand: "Fieldworks",
      },
      {
        offerId: " MUG-001 ",
        gtins: [],
        mpn: "TM-X",
      },
      {
        offerId: "MUG-001",
        gtins: [],
        mpn: "TM-Y",
      },
    ]);
  });

  it("handles TSV with unquoted commas in ignored extra columns and single-column CSV", () => {
    const tsv = "id\tbrand\textra,col\nMUG-001\tFieldworks\talpha,beta\n";
    const tsvRes = parseProductFeed(tsv);
    expect(tsvRes.format).toBe("tsv");
    expect(tsvRes.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(tsvRes.products).toEqual([
      {
        offerId: "MUG-001",
        gtins: [],
        brand: "Fieldworks",
      },
    ]);

    const singleColCsv = "id\nMUG-001\n";
    const singleRes = parseProductFeed(singleColCsv);
    expect(singleRes.format).toBe("csv");
    expect(singleRes.products).toEqual([{ offerId: "MUG-001", gtins: [] }]);
  });
});

describe("parseProductFeed — negative cases (QA-09, QA-10, QA-11)", () => {
  it("rejects ISO-8859-1 XML declaration with ENCODING", () => {
    const xml = readFileSync(fixturePath("m1-negatives", "products-iso-encoding.xml"), "utf8");
    const res = parseProductFeed(xml);
    expect(res.issues.some((i) => i.code === "ENCODING" && i.severity === "error")).toBe(true);
  });

  it("rejects reviews <feed> placed in product slot with WRONG_FILE_SLOT", () => {
    const reviewsXml = readFileSync(fixturePath("reviews.xml"), "utf8");
    const res = parseProductFeed(reviewsXml);
    expect(res.issues.some((i) => i.code === "WRONG_FILE_SLOT" && i.severity === "error")).toBe(true);
    expect(res.products).toEqual([]);
  });

  it("rejects non-2.0 RSS version with UNSUPPORTED_FORMAT", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="1.0"><channel><item><id>A</id></item></channel></rss>`;
    const res = parseProductFeed(xml);
    expect(res.issues.some((i) => i.code === "UNSUPPORTED_FORMAT" && i.severity === "error")).toBe(true);
  });

  it("rejects malformed or truncated XML with INVALID_XML and line/column", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <g:id>MUG-001
    </item>
  </channel>
</rss>`;
    const res = parseProductFeed(xml);
    const issue = res.issues.find((i) => i.code === "INVALID_XML");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("error");
    expect(issue?.location?.line).toBeGreaterThan(1);
    expect(issue?.location?.column).toBeGreaterThan(0);
  });

  it("rejects duplicate target CSV columns with DUPLICATE_COLUMN", () => {
    const csv = readFileSync(fixturePath("m1-negatives", "products-duplicate-col.csv"), "utf8");
    const res = parseProductFeed(csv);
    const issue = res.issues.find((i) => i.code === "DUPLICATE_COLUMN");
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe("error");
    expect(issue?.location?.row).toBe(1);
    expect(issue?.location?.field).toBe("brand");
  });

  it("rejects missing id header and missing row id with MISSING_REQUIRED_FIELD", () => {
    const noHeaderId = parseProductFeed("brand,mpn\nFieldworks,TM-S\n");
    expect(
      noHeaderId.issues.some(
        (i) => i.code === "MISSING_REQUIRED_FIELD" && i.severity === "error"
      )
    ).toBe(true);

    const missingRowId = parseProductFeed("id,brand\nMUG-001,Fieldworks\n   ,Fieldworks\n");
    const rowIssue = missingRowId.issues.find(
      (i) => i.code === "MISSING_REQUIRED_FIELD" && i.location?.row === 3
    );
    expect(rowIssue).toBeDefined();
    expect(missingRowId.missingFieldCounts.id).toBe(1);
  });

  it("reports accurate physical row numbers on ROW_COLUMN_MISMATCH and unclosed CSV quotes even after blank lines", () => {
    const mismatchCsv = "id,brand\nMUG-001,Fieldworks\n\nMUG-002,Fieldworks,EXTRA\n";
    const mismatchRes = parseProductFeed(mismatchCsv);
    const mismatchIssue = mismatchRes.issues.find((i) => i.code === "ROW_COLUMN_MISMATCH");
    expect(mismatchIssue).toBeDefined();
    expect(mismatchIssue?.location?.row).toBe(4);

    const unclosedCsv = 'id,brand\nMUG-001,Fieldworks\n\nMUG-002,"Unclosed quote\n';
    const unclosedRes = parseProductFeed(unclosedCsv);
    const quoteIssue = unclosedRes.issues.find((i) => i.code === "INVALID_CSV");
    expect(quoteIssue).toBeDefined();
    expect(quoteIssue?.location?.row).toBeGreaterThanOrEqual(4);
  });

  it("records DUPLICATE_PRODUCT_ID on exact duplicate offerId", () => {
    const csv = "id,brand\nMUG-001,Fieldworks\nMUG-001,Fieldworks\n";
    const res = parseProductFeed(csv);
    expect(res.duplicateIdCount).toBe(1);
    expect(res.issues.some((i) => i.code === "DUPLICATE_PRODUCT_ID" && i.severity === "error")).toBe(
      true
    );
  });

  it("rejects zero records in RSS and CSV with ZERO_RECORDS", () => {
    const emptyRss = parseProductFeed(
      `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel></channel></rss>`
    );
    expect(emptyRss.issues.some((i) => i.code === "ZERO_RECORDS" && i.severity === "error")).toBe(
      true
    );

    const emptyCsv = parseProductFeed("id,brand\n");
    expect(emptyCsv.issues.some((i) => i.code === "ZERO_RECORDS" && i.severity === "error")).toBe(
      true
    );
  });

  it("aborts immediately when exceeding limits.products (10,000) with PRODUCT_LIMIT_EXCEEDED", () => {
    const rows = ["id"];
    for (let i = 1; i <= limits.products + 1; i++) {
      rows.push(`P-${i}`);
    }
    const res = parseProductFeed(rows.join("\n"));
    expect(
      res.issues.some((i) => i.code === "PRODUCT_LIMIT_EXCEEDED" && i.severity === "error")
    ).toBe(true);
    expect(res.products.length).toBeLessThanOrEqual(limits.products);
  });

  it("aborts on XML nesting depth > 32, node size > 100,000 chars, and inline DOCTYPE", () => {
    const openTags = Array.from({ length: 34 }, (_, i) => `<d${i}>`).join("");
    const closeTags = Array.from({ length: 34 }, (_, i) => `</d${33 - i}>`).join("");
    const deepXml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>${openTags}x${closeTags}</channel></rss>`;
    const deepRes = parseProductFeed(deepXml);
    expect(
      deepRes.issues.some((i) => i.code === "NESTING_LIMIT_EXCEEDED" && i.severity === "error")
    ).toBe(true);

    const bigText = "A".repeat(100_005);
    const bigNodeXml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><item><g:id>MUG-001</g:id><g:brand>${bigText}</g:brand></item></channel></rss>`;
    const bigRes = parseProductFeed(bigNodeXml);
    expect(
      bigRes.issues.some((i) => i.code === "NODE_SIZE_LIMIT_EXCEEDED" && i.severity === "error")
    ).toBe(true);
    expect(JSON.stringify(bigRes.issues)).not.toContain(bigText.slice(0, 100));

    const doctypeXml = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE rss><rss version="2.0"><channel><item><id>A</id></item></channel></rss>`;
    const doctypeRes = parseProductFeed(doctypeXml);
    expect(doctypeRes.issues.some((i) => i.code === "UNSAFE_XML" && i.severity === "error")).toBe(
      true
    );
  });
});
