import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/site-config";

export const metadata: Metadata = buildPageMetadata({
  title: "How to Diagnose Product Review ID and Variant Mismatches",
  description:
    "Step-by-step guide to diagnosing Offer ID, GTIN, Brand+MPN, and variant-level mismatches between a Merchant Center product feed and a Product Reviews XML 2.5 feed.",
  path: "/guides/product-review-id-mismatch/",
});

export default function ProductReviewIdMismatchGuide() {
  return (
    <article className="max-w-3xl space-y-7 leading-relaxed [overflow-wrap:anywhere]">
      <header className="space-y-3">
        <p className="text-xs font-semibold tracking-wide text-accent uppercase">
          Diagnostic Guide
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          How to Diagnose Product Review ID and Variant Mismatches
        </h1>
        <p className="text-muted sm:text-lg">
          Walk through a deterministic process to find why reviews fail to bind to specific catalog
          variants without guessing or rewriting review records.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">1. Confirm both snapshots share the same scope</h2>
        <p>
          Before comparing identifiers, verify that your product feed (RSS 2.0 XML, CSV, or TSV)
          and your Google Product Reviews XML 2.5 snapshot represent the exact same merchant, target
          market, language, and feed label. Comparing a US English catalog against a multi-market
          review export creates false unmatched findings.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">
          2. Trace a synthetic variant pair: MUG-001 vs. MUG-002
        </h2>
        <p>
          Consider a catalog containing two mug variants under the shared{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            item_group_id
          </code>{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">MUG-GROUP</code>:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Variant 1 (<code className="font-mono text-sm">MUG-001</code>)</strong>: Blue
            mug with Offer ID <code className="font-mono text-sm">MUG-001</code>, Brand{" "}
            <code className="font-mono text-sm">Fieldworks</code>, and MPN{" "}
            <code className="font-mono text-sm">FW-MUG-BLUE</code>.
          </li>
          <li>
            <strong>Variant 2 (<code className="font-mono text-sm">MUG-002</code>)</strong>: Green
            mug with Offer ID <code className="font-mono text-sm">MUG-002</code>, Brand{" "}
            <code className="font-mono text-sm">Fieldworks</code>, and MPN{" "}
            <code className="font-mono text-sm">FW-MUG-GREEN</code>.
          </li>
        </ul>
        <p>
          When each review relation is evaluated from strongest evidence to weakest, three distinct
          diagnostic outcomes appear:
        </p>
        <ol className="list-decimal space-y-2 pl-6">
          <li>
            <strong>Direct Offer ID match (<code className="font-mono text-sm">EXACT_OFFER_ID</code>)</strong>:
            The review lists <code className="font-mono text-sm">&lt;offer_id&gt;MUG-001&lt;/offer_id&gt;</code>,
            matching <code className="font-mono text-sm">MUG-001</code> byte-for-byte (same casing
            and whitespace).
          </li>
          <li>
            <strong>Parent-group or URL ambiguity (<code className="font-mono text-sm">AMBIGUOUS</code>)</strong>:
            The review omits <code className="font-mono text-sm">MUG-001</code> and{" "}
            <code className="font-mono text-sm">MUG-002</code> and only sends{" "}
            <code className="font-mono text-sm">item_group_id</code>{" "}
            <code className="font-mono text-sm">MUG-GROUP</code> or a parent product URL without
            a variant query parameter. Both <code className="font-mono text-sm">MUG-001</code> and{" "}
            <code className="font-mono text-sm">MUG-002</code> remain candidates, because a parent
            identifier cannot pick a single SKU.
          </li>
          <li>
            <strong>Single candidate fallback (<code className="font-mono text-sm">EXACT_GTIN_CANDIDATE</code> or{" "}
            <code className="font-mono text-sm">BRAND_MPN_CANDIDATE</code>)</strong>:
            The review omits Offer IDs (or sends an unmapped Offer ID), but provides a valid unique
            GTIN or an unambiguous Brand+MPN pair (<code className="font-mono text-sm">Fieldworks</code>{" "}
            + <code className="font-mono text-sm">FW-MUG-GREEN</code>) pointing strictly to{" "}
            <code className="font-mono text-sm">MUG-002</code>.
          </li>
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">3. Watch for whitespace, casing, and conflicts</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Case &amp; whitespace drift</strong>: Offer IDs differing only by uppercase/lowercase
            or repeated spaces never auto-confirm as <code className="font-mono text-sm">EXACT_OFFER_ID</code>;
            they surface warnings so you can align exact strings across both feeds.
          </li>
          <li>
            <strong>Strong ID conflicts (<code className="font-mono text-sm">CONFLICT</code>)</strong>:
            If <code className="font-mono text-sm">&lt;offer_id&gt;</code> points to{" "}
            <code className="font-mono text-sm">MUG-001</code> while a valid unique{" "}
            <code className="font-mono text-sm">&lt;gtin&gt;</code> on the same{" "}
            <code className="font-mono text-sm">&lt;product&gt;</code> points to{" "}
            <code className="font-mono text-sm">MUG-002</code>, the tool flags{" "}
            <code className="font-mono text-sm">CONFLICT</code> rather than hiding the discrepancy.
          </li>
          <li>
            <strong>SKU vs. Offer ID isolation</strong>: Review{" "}
            <code className="font-mono text-sm">&lt;sku&gt;</code> values are only compared against
            explicit catalog <code className="font-mono text-sm">sku</code> fields and are never
            treated as equivalent to <code className="font-mono text-sm">id</code> or{" "}
            <code className="font-mono text-sm">mpn</code>.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">4. Export the CSV and fix at the source</h2>
        <p>
          Expand individual findings in the inspector to compare raw review identifiers side-by-side
          against candidate catalog products, then download{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            review-feed-audit.csv
          </code>{" "}
          to share actionable row-level fixes with your feed manager or review platform.
        </p>
      </section>

      <nav aria-label="Related links" className="flex flex-wrap gap-5 border-t border-line pt-5 text-sm font-semibold">
        <Link href="/" prefetch={false} className="text-accent underline">
          Run the feed matcher
        </Link>
        <Link href="/guides/google-product-review-feed-2-5/" prefetch={false} className="text-ink underline">
          Product Review Feed 2.5 spec guide
        </Link>
        <Link href="/guides/missing-product-id/" prefetch={false} className="text-ink underline">
          Missing or invalid product_id guide
        </Link>
      </nav>
    </article>
  );
}
