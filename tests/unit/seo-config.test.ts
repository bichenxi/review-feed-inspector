import { describe, expect, it } from "vitest";
import {
  buildHeadersContent,
  canonicalUrl,
  getSiteConfig,
} from "../../lib/site-config";

describe("getSiteConfig & canonicalUrl", () => {
  it("defaults to non-indexable preview mode on empty env", () => {
    const cfg = getSiteConfig({});
    expect(cfg).toEqual({
      isProduction: false,
      indexable: false,
      origin: null,
    });
    expect(canonicalUrl("/", cfg)).toBeNull();
    expect(canonicalUrl("/privacy/", cfg)).toBeNull();
  });

  it("stays non-indexable when NEXT_PUBLIC_SITE_MODE=production lacks a valid public HTTPS origin", () => {
    expect(getSiteConfig({ NEXT_PUBLIC_SITE_MODE: "production" }).indexable).toBe(false);
    expect(
      getSiteConfig({
        NEXT_PUBLIC_SITE_MODE: "production",
        NEXT_PUBLIC_SITE_ORIGIN: "http://inspector.example.com",
      }).indexable
    ).toBe(false);
    expect(
      getSiteConfig({
        NEXT_PUBLIC_SITE_MODE: "production",
        NEXT_PUBLIC_SITE_ORIGIN: "https://preview.review-feed-inspector.pages.dev",
      }).indexable
    ).toBe(false);
    expect(
      getSiteConfig({
        NEXT_PUBLIC_SITE_MODE: "production",
        NEXT_PUBLIC_SITE_ORIGIN: "https://localhost:4173",
      }).indexable
    ).toBe(false);
    expect(
      getSiteConfig({
        NEXT_PUBLIC_SITE_MODE: "production",
        NEXT_PUBLIC_SITE_ORIGIN: "https://127.0.0.1",
      }).indexable
    ).toBe(false);
  });

  it("enables indexing and builds trailing-slash canonical URLs when production + valid HTTPS origin are set", () => {
    const cfg = getSiteConfig({
      NEXT_PUBLIC_SITE_MODE: "production",
      NEXT_PUBLIC_SITE_ORIGIN: "https://inspector.example.com/",
    });
    expect(cfg).toEqual({
      isProduction: true,
      indexable: true,
      origin: "https://inspector.example.com",
    });

    expect(canonicalUrl("/", cfg)).toBe("https://inspector.example.com/");
    expect(canonicalUrl("/privacy", cfg)).toBe("https://inspector.example.com/privacy/");
    expect(canonicalUrl("/privacy/", cfg)).toBe("https://inspector.example.com/privacy/");
    expect(canonicalUrl("/guides/product-review-id-mismatch", cfg)).toBe(
      "https://inspector.example.com/guides/product-review-id-mismatch/"
    );
  });
});

describe("buildHeadersContent", () => {
  it("keeps X-Robots-Tag: noindex, nofollow and all security headers in preview mode in preview.py format", () => {
    const headers = buildHeadersContent(false);
    const [rule, ...lines] = headers.trimEnd().split("\n");
    expect(rule).toBe("/*");
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) {
      expect(line.startsWith("  ")).toBe(true);
    }
    expect(headers).toContain("X-Robots-Tag: noindex, nofollow");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("Referrer-Policy: no-referrer");
    expect(headers).toContain("Content-Security-Policy: default-src 'self'");
  });

  it("omits X-Robots-Tag while preserving all security headers in production mode", () => {
    const headers = buildHeadersContent(true);
    const [rule, ...lines] = headers.trimEnd().split("\n");
    expect(rule).toBe("/*");
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) {
      expect(line.startsWith("  ")).toBe(true);
    }
    expect(headers).not.toContain("X-Robots-Tag");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("Referrer-Policy: no-referrer");
    expect(headers).toContain("Content-Security-Policy: default-src 'self'");
  });
});

it("fails closed when production variables leak to a Pages preview branch", () => {
  expect(getSiteConfig({ CF_PAGES_BRANCH: "feat/test", NEXT_PUBLIC_SITE_MODE: "production",
    NEXT_PUBLIC_SITE_ORIGIN: "https://inspector.example.com" }).indexable).toBe(false);
});
