import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/site-config";

export const metadata: Metadata = buildPageMetadata({
  title: "Google Product Review Feed 2.5: Offer IDs vs. GTINs",
  description:
    "Understand the Google Product Review Feed 2.5 XML hierarchy, when Offer IDs outperform GTINs, how 14-digit GTIN normalization works, and why legacy 2.4 opens read-only.",
  path: "/guides/google-product-review-feed-2-5/",
});

export default function ProductReviewFeed25Guide() {
  return (
    <article className="max-w-3xl space-y-7 leading-relaxed [overflow-wrap:anywhere]">
      <header className="space-y-3">
        <p className="text-xs font-semibold tracking-wide text-accent uppercase">
          Schema Reference
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Google Product Review Feed 2.5: Offer IDs vs. GTINs
        </h1>
        <p className="text-muted sm:text-lg">
          How Google Product Reviews XML 2.5 organizes product identifiers and when to rely on
          Offer IDs versus GTINs for accurate Shopping review matching.
        </p>
        <p className="text-xs text-muted">
          Official reference:{" "}
          <a
            href="https://developers.google.com/product-review-feeds/schema/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-accent underline"
          >
            Google Product Review Feeds XML Schema
          </a>{" "}
          (schema version <code className="font-mono">2.5</code>, documentation verified{" "}
          <strong>Last updated 2026-12-17 UTC</strong>).
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Core XML 2.5 hierarchy</h2>
        <p>
          In schema version <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">2.5</code>,
          a feed declares <code className="font-mono text-sm">&lt;feed&gt;&lt;version&gt;2.5&lt;/version&gt;</code>{" "}
          and nests each review relation along the path{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            feed / reviews / review / products / product
          </code>
          . Inside each <code className="font-mono text-sm">&lt;product&gt;</code> node:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <code className="font-mono text-sm">&lt;product_ids&gt;</code> groups typed identifier
            containers: <code className="font-mono text-sm">&lt;offer_ids&gt;/&lt;offer_id&gt;</code>,{" "}
            <code className="font-mono text-sm">&lt;gtins&gt;/&lt;gtin&gt;</code>,{" "}
            <code className="font-mono text-sm">&lt;brands&gt;/&lt;brand&gt;</code>,{" "}
            <code className="font-mono text-sm">&lt;mpns&gt;/&lt;mpn&gt;</code>,{" "}
            <code className="font-mono text-sm">&lt;skus&gt;/&lt;sku&gt;</code>, and{" "}
            <code className="font-mono text-sm">&lt;item_group_ids&gt;/&lt;item_group_id&gt;</code>.
          </li>
          <li>
            <code className="font-mono text-sm">&lt;product_url&gt;</code> sits directly under{" "}
            <code className="font-mono text-sm">&lt;product&gt;</code> as a sibling of{" "}
            <code className="font-mono text-sm">&lt;product_ids&gt;</code>.
          </li>
        </ul>
        <p>
          Legacy <code className="font-mono text-sm">2.4</code> exports remain useful for inspection,
          but Review Feed Inspector opens them in read-only warning mode rather than generating
          normal 2.5 match coverage metrics.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Offer ID vs. GTIN matching behavior</h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-slate-50">
              <tr>
                <th className="px-4 py-3 font-semibold">Identifier</th>
                <th className="px-4 py-3 font-semibold">Best used for</th>
                <th className="px-4 py-3 font-semibold">Matching precision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="px-4 py-3 font-mono text-xs">Offer ID (&lt;offer_id&gt;)</td>
                <td className="px-4 py-3">
                  Exact variant-level matching to your Merchant Center{" "}
                  <code className="font-mono text-xs">id</code> (even for custom or private-label
                  products without barcodes).
                </td>
                <td className="px-4 py-3">
                  Exact string match (preserves leading zeros, spaces, and case).
                </td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-mono text-xs">GTIN (&lt;gtin&gt;)</td>
                <td className="px-4 py-3">
                  Standardized retail items with valid 8, 12, 13, or 14-digit GS1 barcodes when
                  Offer IDs differ or are unavailable.
                </td>
                <td className="px-4 py-3">
                  Validated with Mod-10 check digit and zero-padded to 14 digits for comparison.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Keep in mind that a valid GTIN shared across two catalog items (for example, duplicate
          listings or multi-pack records) produces an <code className="font-mono text-sm">AMBIGUOUS</code>{" "}
          finding instead of picking the first item. Providing exact{" "}
          <code className="font-mono text-sm">&lt;offer_id&gt;</code> values gives the clearest
          1-to-1 attribution per variant.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Practical export tips</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            Keep exact Offer IDs un-trimmed and avoid changing case between your Merchant Center feed
            and review exporter.
          </li>
          <li>
            Validate that 12-digit UPCs and 13-digit EANs pass Mod-10 check-digit validation before
            exporting; malformed digits are ignored as strong match evidence.
          </li>
          <li>
            Remember that browser checks perform structural diagnostics only—use Google&apos;s
            published 2.5 XSD when verifying full XML schema compliance in CI.
          </li>
        </ul>
      </section>

      <nav aria-label="Related links" className="flex flex-wrap gap-5 border-t border-line pt-5 text-sm font-semibold">
        <Link href="/" prefetch={false} className="text-accent underline">
          Compare your feeds now
        </Link>
        <Link href="/guides/product-review-id-mismatch/" prefetch={false} className="text-ink underline">
          ID &amp; variant mismatch guide
        </Link>
        <Link href="/guides/missing-product-id/" prefetch={false} className="text-ink underline">
          Missing or invalid product_id guide
        </Link>
      </nav>
    </article>
  );
}
