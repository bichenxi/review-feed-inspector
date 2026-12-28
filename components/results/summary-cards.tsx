import { calculateCoverageRate } from "@/lib/feed/match";
import type { AuditSummary, FeedIssue } from "@/lib/feed/types";

interface SummaryCardsProps {
  summary: AuditSummary;
  issues: readonly FeedIssue[];
  feedLabel?: string;
}

export default function SummaryCards({
  summary,
  issues,
  feedLabel,
}: SummaryCardsProps) {
  const coverageRate = calculateCoverageRate(summary, issues);
  const coveragePercent =
    coverageRate !== null ? `${Number((coverageRate * 100).toFixed(1))}%` : null;

  return (
    <div className="space-y-4">
      {feedLabel ? (
        <p className="text-sm font-medium text-muted">
          Feed label: <span className="font-semibold text-ink">{feedLabel}</span>
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Products
          </p>
          <p className="mt-1 text-2xl font-bold text-ink">
            {summary.products.toLocaleString("en-US")}
          </p>
          <p className="mt-1 text-xs text-muted">Unique catalog items</p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Reviews
          </p>
          <p className="mt-1 text-2xl font-bold text-ink">
            {summary.reviews.toLocaleString("en-US")}
          </p>
          <p className="mt-1 text-xs text-muted">Deduplicated review IDs</p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Relations
          </p>
          <p className="mt-1 text-2xl font-bold text-ink">
            {summary.relations.toLocaleString("en-US")}
          </p>
          <p className="mt-1 text-xs text-muted">Review-to-product entries</p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Offer references
          </p>
          <p className="mt-1 text-2xl font-bold text-ink">
            {summary.offerReferences.toLocaleString("en-US")}
          </p>
          <p className="mt-1 text-xs text-muted">Raw &lt;offer_id&gt; tags</p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Direct coverage
          </p>
          <p className="mt-1 text-2xl font-bold text-accent">
            {summary.directOfferIds.length} / {summary.products}
            {coveragePercent !== null ? (
              <span className="ml-2 text-base font-semibold">({coveragePercent})</span>
            ) : null}
          </p>
          <p className="mt-1 text-xs text-muted">
            {coveragePercent !== null
              ? `${summary.uncoveredOfferIds.length} uncovered product(s)`
              : summary.products === 0
                ? "Percentage omitted (zero products)"
                : "Percentage omitted (blocking errors present)"}
          </p>
        </div>
      </div>

      <dl className="flex flex-wrap gap-2 text-xs">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-900">
          <dt className="inline font-semibold">Direct: </dt>
          <dd className="inline">{summary.byStatus.EXACT_OFFER_ID}</dd>
        </div>
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-teal-900">
          <dt className="inline font-semibold">GTIN candidate: </dt>
          <dd className="inline">{summary.byStatus.EXACT_GTIN_CANDIDATE}</dd>
        </div>
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-sky-900">
          <dt className="inline font-semibold">Brand+MPN candidate: </dt>
          <dd className="inline">{summary.byStatus.BRAND_MPN_CANDIDATE}</dd>
        </div>
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-amber-900">
          <dt className="inline font-semibold">Ambiguous: </dt>
          <dd className="inline">{summary.byStatus.AMBIGUOUS}</dd>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-red-900">
          <dt className="inline font-semibold">Conflict: </dt>
          <dd className="inline">{summary.byStatus.CONFLICT}</dd>
        </div>
        <div className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-slate-800">
          <dt className="inline font-semibold">Unmatched: </dt>
          <dd className="inline">{summary.byStatus.UNMATCHED}</dd>
        </div>
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-rose-900">
          <dt className="inline font-semibold">Input errors: </dt>
          <dd className="inline">{summary.byStatus.INPUT_ERROR}</dd>
        </div>
      </dl>
    </div>
  );
}
