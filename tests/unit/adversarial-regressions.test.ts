import { describe, expect, it } from "vitest";
import { buildProductIndex } from "../../lib/feed/index";
import { auditFeeds } from "../../lib/feed/match";
import { parseProductFeed } from "../../lib/feed/parse-product";
import { prepareSlot, runAuditSession } from "../../lib/feed/worker-session";
import type { Product, Review, ScopeConfirmation } from "../../lib/feed/types";

const confirmedScope: ScopeConfirmation = {
  sameMerchant: true,
  sameMarket: true,
  sameLanguage: true,
};

describe("Adversarial regressions", () => {
  it("scrubs sensitive URL credentials/query params in parseProductFeed & prepareSlot and preserves byUrl match parity with reviews", async () => {
    const prodXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <g:id>MUG-1</g:id>
      <g:link>https://user:pass@example.org/mug/alice@secret.test?variant=1&amp;token=tok_secret&amp;email=bob@secret.test</g:link>
    </item>
  </channel>
</rss>`;
    const revXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <version>2.5</version>
  <reviews>
    <review>
      <review_id>R-URL-PARITY</review_id>
      <products>
        <product>
          <product_ids />
          <product_url>https://user:pass@example.org/mug/alice@secret.test?variant=1&amp;token=tok_secret&amp;email=bob@secret.test</product_url>
        </product>
      </products>
    </review>
  </reviews>
</feed>`;

    const prepProd = await prepareSlot("product", new Blob([prodXml]), "local");
    const prepRev = await prepareSlot("reviews", new Blob([revXml]), "local");

    expect(prepProd.ok).toBe(true);
    expect(prepRev.ok).toBe(true);

    const serializedPreparedProduct = JSON.stringify(prepProd);
    expect(serializedPreparedProduct).not.toContain("tok_secret");
    expect(serializedPreparedProduct).not.toContain("alice@secret.test");
    expect(serializedPreparedProduct).not.toContain("bob@secret.test");
    expect(serializedPreparedProduct).not.toContain("user:pass");

    const sessionRes = runAuditSession({
      product: prepProd.parsedProduct!,
      reviews: prepRev.parsedReviews!,
      scope: confirmedScope,
    });
    expect(sessionRes.ok).toBe(true);

    const finding = sessionRes.session?.audit.findings[0];
    expect(finding?.status).toBe("AMBIGUOUS");
    expect(finding?.reasonCodes).toContain("WEAK_ONLY");
    expect(finding?.candidateOfferIds).toEqual(["MUG-1"]);
  });

  it("supports RFC-4180 quoted multiline header fields when detecting CSV format", () => {
    const csv = '"notes\nline2",id,brand\nhello,MUG-1,Fieldworks\n';
    const res = parseProductFeed(csv);

    expect(res.format).toBe("csv");
    expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(res.products).toEqual([
      {
        offerId: "MUG-1",
        gtins: [],
        brand: "Fieldworks",
      },
    ]);
  });

  it("does not misclassify a single Product with equivalent GTINs as DUPLICATE_GTIN", () => {
    const products: Product[] = [
      {
        offerId: "MUG-1",
        gtins: ["036000291452", "00036000291452"],
      },
    ];
    const reviews: Review[] = [
      {
        reviewId: "R-GTIN-SINGLE-PRODUCT",
        relations: [
          {
            reviewId: "R-GTIN-SINGLE-PRODUCT",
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
    ];

    const index = buildProductIndex(products);
    expect(index.byGTIN.get("00036000291452")).toHaveLength(1);

    const audit = auditFeeds({
      products,
      index,
      reviews,
      rowErrors: [],
      issues: [],
      scope: confirmedScope,
    });

    expect(audit.findings[0]?.status).toBe("EXACT_GTIN_CANDIDATE");
    expect(audit.findings[0]?.reasonCodes).not.toContain("DUPLICATE_GTIN");
    expect(audit.findings[0]?.candidateOfferIds).toEqual(["MUG-1"]);
  });
});
