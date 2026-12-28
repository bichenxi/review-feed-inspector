import { describe, expect, it } from "vitest";
import { buildProductIndex } from "../../lib/feed/index";
import {
  foldSpaces,
  normalizeUrlForCompare,
  scrubSensitiveUrl,
  validateAndNormalizeGtin,
} from "../../lib/feed/normalize";
import type { Product } from "../../lib/feed/types";

describe("foldSpaces", () => {
  it("trims outer whitespace and collapses consecutive internal whitespace while preserving case", () => {
    expect(foldSpaces("  A   B  ")).toBe("A B");
    expect(foldSpaces(" \tMug\n\n  One \r\n ")).toBe("Mug One");
    expect(foldSpaces("MUG-001")).toBe("MUG-001");
  });
});

describe("validateAndNormalizeGtin (QA-05)", () => {
  it.each([
    ["73513537", "00000073513537"],
    ["036000291452", "00036000291452"],
    ["4006381333931", "04006381333931"],
    ["00036000291452", "00036000291452"],
  ])("validates and zero-pads %s -> %s while preserving raw string", (raw, normalized14) => {
    expect(validateAndNormalizeGtin(raw)).toEqual({
      ok: true,
      raw,
      normalized14,
    });
  });

  it("maps 12-digit 036000291452 and 14-digit 00036000291452 to the same key", () => {
    const g12 = validateAndNormalizeGtin("036000291452");
    const g14 = validateAndNormalizeGtin("00036000291452");
    expect(g12.ok && g14.ok).toBe(true);
    if (g12.ok && g14.ok) {
      expect(g12.normalized14).toBe(g14.normalized14);
      expect(g12.raw).toBe("036000291452");
      expect(g14.raw).toBe("00036000291452");
    }
  });

  it("rejects invalid check digit 036000291453 with INVALID_GTIN_CHECK_DIGIT", () => {
    expect(validateAndNormalizeGtin("036000291453")).toEqual({
      ok: false,
      raw: "036000291453",
      reason: "INVALID_GTIN_CHECK_DIGIT",
    });
  });

  it.each(["1234567", "123456789", "123456789012345", "0360-00291452", "03600029145A", "٠٣٦٠٠٠٢٩١٤٥٢"])(
    "rejects non-ASCII or invalid-length GTIN %s with INVALID_GTIN_FORMAT",
    (raw) => {
      expect(validateAndNormalizeGtin(raw)).toEqual({
        ok: false,
        raw,
        reason: "INVALID_GTIN_FORMAT",
      });
    }
  );
});

describe("normalizeUrlForCompare & scrubSensitiveUrl", () => {
  it("normalizes scheme/host case and default ports while preserving query and locale path", () => {
    expect(normalizeUrlForCompare("HTTPS://EXAMPLE.ORG:443/en-gb/mug?variant=001")).toBe(
      "https://example.org/en-gb/mug?variant=001"
    );
    expect(normalizeUrlForCompare("http://EXAMPLE.ORG:80/mug?variant=002")).toBe(
      "http://example.org/mug?variant=002"
    );
    expect(normalizeUrlForCompare("https://EXAMPLE.ORG:8443/mug")).toBe(
      "https://example.org:8443/mug"
    );
  });

  it("keeps distinct variants and locale paths distinct", () => {
    const v1 = normalizeUrlForCompare("https://example.org/mug?variant=001");
    const v2 = normalizeUrlForCompare("https://example.org/mug?variant=002");
    const uk = normalizeUrlForCompare("https://example.org/en-gb/mug");
    const us = normalizeUrlForCompare("https://example.org/en-us/mug");
    expect(v1).not.toBe(v2);
    expect(uk).not.toBe(us);
  });

  it.each(["javascript:alert(1)", "ftp://example.org/mug", "data:text/plain,hi", "not a url"])(
    "rejects non-http(s) or invalid URL %s",
    (raw) => {
      expect(normalizeUrlForCompare(raw)).toBeNull();
    }
  );

  it("scrubs sensitive query parameters and email-like strings while preserving non-sensitive params", () => {
    const raw =
      "https://example.org/mug?variant=001&token=tok_123&auth=a&sig=s&email=buyer@example.org&access_token=xyz&user=hello@example.com";
    const scrubbed = scrubSensitiveUrl(raw);
    expect(scrubbed).toContain("variant=001");
    expect(scrubbed).not.toContain("tok_123");
    expect(scrubbed).not.toContain("buyer@example.org");
    expect(scrubbed).not.toContain("hello@example.com");
    expect(scrubbed).not.toContain("xyz");
  });
});

describe("buildProductIndex", () => {
  it("indexes all keys as multi-value arrays preserving source order without overwriting duplicates", () => {
    const p1: Product = {
      offerId: " MUG-001 ",
      gtins: ["036000291452", "036000291453"],
      brand: "A|B",
      mpn: "C",
      sku: "EXPLICIT-SKU-1",
      itemGroupId: "GRP-100",
      link: "HTTPS://EXAMPLE.ORG/mug?variant=001",
    };
    const p2: Product = {
      offerId: "MUG-001",
      gtins: ["00036000291452"],
      brand: "A",
      mpn: "B|C",
      itemGroupId: "GRP-100",
      link: "https://example.org/mug?variant=002",
    };
    const p3: Product = {
      offerId: "mug-001",
      gtins: [],
      brand: "Fieldworks",
      mpn: "MUG-001",
      itemGroupId: "GRP-100",
      link: "https://example.org/mug?variant=001",
    };
    const p4: Product = {
      offerId: "MUG-001",
      gtins: [],
      brand: "Other",
      mpn: "OT-1",
    };

    const idx = buildProductIndex([p1, p2, p3, p4]);

    // Exact raw offerId preserves whitespace & duplicates in source order
    expect(idx.byOfferId.get(" MUG-001 ")).toEqual([p1]);
    expect(idx.byOfferId.get("MUG-001")).toEqual([p2, p4]);
    expect(idx.byOfferId.get("mug-001")).toEqual([p3]);

    // Folded & lower maps
    expect(idx.byOfferIdFolded.get("MUG-001")).toEqual([p1, p2, p4]);
    expect(idx.byOfferIdLower.get("mug-001")).toEqual([p1, p2, p3, p4]);

    // GTIN indexes valid 14-padded only (invalid 036000291453 excluded)
    expect(idx.byGTIN.get("00036000291452")).toEqual([p1, p2]);
    expect(idx.byGTIN.get("00036000291453")).toBeUndefined();

    // Nested brand+mpn has zero pipe-concatenation collision
    expect(idx.byBrandMpn.get("A|B")?.get("C")).toEqual([p1]);
    expect(idx.byBrandMpn.get("A")?.get("B|C")).toEqual([p2]);

    // bySku uses explicit sku ONLY (never offerId or mpn)
    expect(idx.bySku.get("EXPLICIT-SKU-1")).toEqual([p1]);
    expect(idx.bySku.get("MUG-001")).toBeUndefined();

    // byGroup and byUrl preserve source order
    expect(idx.byGroup.get("GRP-100")).toEqual([p1, p2, p3]);
    expect(idx.byUrl.get("https://example.org/mug?variant=001")).toEqual([p1, p3]);
    expect(idx.byUrl.get("https://example.org/mug?variant=002")).toEqual([p2]);
  });
});
