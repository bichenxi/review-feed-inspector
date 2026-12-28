import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/site-config";

export const metadata: Metadata = buildPageMetadata({
  title: "Fixing missing/invalid product_id and STRONG_IDS_NOT_PRESENT",
  description:
    "How to troubleshoot Merchant Center missing/invalid product_id warnings and STRONG_IDS_NOT_PRESENT findings in Product Reviews XML feeds, plus when to escalate to your review aggregator.",
  path: "/guides/missing-product-id/",
});

export default function MissingProductIdGuide() {
  return (
    <article className="max-w-3xl space-y-7 leading-relaxed [overflow-wrap:anywhere]">
      <header className="space-y-3">
        <p className="text-xs font-semibold tracking-wide text-accent uppercase">
          Troubleshooting
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Fixing missing/invalid product_id and STRONG_IDS_NOT_PRESENT
        </h1>
        <p className="text-muted sm:text-lg">
          What causes unmatched product references when Merchant Center reports{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            missing/invalid product_id
          </code>{" "}
          or when the inspector flags{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            STRONG_IDS_NOT_PRESENT
          </code>
          .
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">What the warnings mean</h2>
        <p>
          In Google Merchant Center,{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            missing/invalid product_id
          </code>{" "}
          indicates that review records either lack strong product identifiers or contain values
          that fail validation against your catalog. See Google&apos;s native guidance on{" "}
          <a
            href="https://support.google.com/merchants/answer/14620978"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-accent underline"
          >
            Product Ratings feed diagnostics
          </a>{" "}
          for Merchant Center status definitions.
        </p>
        <p>
          Inside Review Feed Inspector, a{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            &lt;product&gt;
          </code>{" "}
          block that parses cleanly as XML 2.5 but contains no strong matching evidence (no matching{" "}
          <code className="font-mono text-sm">offer_id</code>, valid{" "}
          <code className="font-mono text-sm">gtin</code>, or complete{" "}
          <code className="font-mono text-sm">brand</code> +{" "}
          <code className="font-mono text-sm">mpn</code> pair) is reported as{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">UNMATCHED</code>{" "}
          with reason code{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            STRONG_IDS_NOT_PRESENT
          </code>{" "}
          (or specific validation codes like{" "}
          <code className="font-mono text-sm">INVALID_GTIN_CHECK_DIGIT</code> or{" "}
          <code className="font-mono text-sm">INCOMPLETE_BRAND_MPN</code>).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Common root causes</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Empty or omitted <code className="font-mono text-sm">&lt;product_ids&gt;</code></strong>:
            The review export only includes a <code className="font-mono text-sm">&lt;product_url&gt;</code>{" "}
            or <code className="font-mono text-sm">&lt;sku&gt;</code>, neither of which guarantees
            variant-level matching.
          </li>
          <li>
            <strong>Internal storefront IDs instead of Merchant Center Offer IDs</strong>: Your
            ecommerce store exports internal database IDs (for example{" "}
            <code className="font-mono text-sm">9007199254740993</code>) while your shopping feed
            uses prefixed IDs (for example <code className="font-mono text-sm">shopify_US_...</code>).
          </li>
          <li>
            <strong>Broken GTIN check digits or truncated leading zeros</strong>: Spreadsheet edits
            stripped leading zeros from 12/13-digit barcodes or rounded long numeric IDs.
          </li>
          <li>
            <strong>Partial Brand or MPN</strong>: Exporting{" "}
            <code className="font-mono text-sm">&lt;brand&gt;</code> without{" "}
            <code className="font-mono text-sm">&lt;mpn&gt;</code> (or exporting multiple un-paired
            brands and MPNs in one <code className="font-mono text-sm">&lt;product&gt;</code>) cannot
            form a strong match.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">When to escalate to aggregator support</h2>
        <p>
          If your review platform pushes feeds directly via API or only gives you a generic CSV
          export instead of a Google Product Reviews XML 2.5 snapshot, you cannot verify exact
          submitted XML tags locally. Export the diagnostic{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            review-feed-audit.csv
          </code>{" "}
          for any snapshot you do have and ask your review aggregator support team to:
        </p>
        <ol className="list-decimal space-y-2 pl-6">
          <li>
            Confirm which identifier field (<code className="font-mono text-sm">offer_id</code>,{" "}
            <code className="font-mono text-sm">gtin</code>, or{" "}
            <code className="font-mono text-sm">brand</code> +{" "}
            <code className="font-mono text-sm">mpn</code>) is mapped to your active Merchant Center
            feed for that market and language.
          </li>
          <li>
            Verify that variant-level Offer IDs (not parent product IDs or storefront SKUs) are
            populated inside <code className="font-mono text-sm">&lt;offer_ids&gt;</code>.
          </li>
          <li>
            Check whether a recently merged or archived catalog product caused{" "}
            <code className="font-mono text-sm">missing/invalid product_id</code> rejections in the
            last feed push.
          </li>
        </ol>
      </section>

      <nav aria-label="Related links" className="flex flex-wrap gap-5 border-t border-line pt-5 text-sm font-semibold">
        <Link href="/" prefetch={false} className="text-accent underline">
          Inspect your feeds locally
        </Link>
        <Link href="/guides/product-review-id-mismatch/" prefetch={false} className="text-ink underline">
          ID &amp; variant mismatch guide
        </Link>
        <Link href="/guides/google-product-review-feed-2-5/" prefetch={false} className="text-ink underline">
          Product Review Feed 2.5 spec guide
        </Link>
      </nav>
    </article>
  );
}
