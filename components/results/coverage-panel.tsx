import type { UncoveredProductEntry } from "@/lib/feed/types";

interface CoveragePanelProps {
  directOfferIds: readonly string[];
  uncoveredProducts: readonly UncoveredProductEntry[];
  searchQuery: string;
}

export default function CoveragePanel({
  directOfferIds,
  uncoveredProducts,
  searchQuery,
}: CoveragePanelProps) {
  const needle = searchQuery.trim().toLowerCase();
  const filteredDirect = needle
    ? directOfferIds.filter((id) => id.toLowerCase().includes(needle))
    : directOfferIds;
  const filteredUncovered = needle
    ? uncoveredProducts.filter(
        (entry) =>
          entry.offerId.toLowerCase().includes(needle) ||
          entry.candidateStatuses.some((s) => s.toLowerCase().includes(needle))
      )
    : uncoveredProducts;

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold text-ink">
          Directly covered products ({filteredDirect.length})
        </h3>
        <p className="mt-1 text-xs text-muted">
          Product Offer IDs matched by at least one exact review &lt;offer_id&gt;.
        </p>
        {filteredDirect.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No directly covered products match.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {filteredDirect.slice(0, 100).map((offerId) => (
              <li
                key={offerId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-sm"
              >
                <span className="font-mono font-semibold text-ink">{offerId}</span>
                <span className="rounded border border-emerald-200 bg-white px-2 py-0.5 text-xs font-medium text-emerald-900">
                  EXACT_OFFER_ID
                </span>
              </li>
            ))}
            {filteredDirect.length > 100 ? (
              <li className="text-xs text-muted">
                Showing first 100 of {filteredDirect.length}. Use search to narrow down.
              </li>
            ) : null}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold text-ink">
          Uncovered products ({filteredUncovered.length})
        </h3>
        <p className="mt-1 text-xs text-muted">
          Catalog products without an exact Offer ID review match. Candidate-only matches remain listed here.
        </p>
        {filteredUncovered.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No uncovered products match.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {filteredUncovered.slice(0, 100).map((entry) => (
              <li
                key={entry.offerId}
                className="rounded-lg border border-line bg-slate-50/60 px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-ink">{entry.offerId}</span>
                  <span
                    className={
                      entry.hasCandidates
                        ? "rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900"
                        : "rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800"
                    }
                  >
                    {entry.hasCandidates ? "Has candidate matches" : "No candidates found"}
                  </span>
                </div>
                {entry.candidateStatuses.length > 0 ? (
                  <p className="mt-1.5 text-xs text-muted">
                    Candidate statuses: {entry.candidateStatuses.join(", ")}
                  </p>
                ) : null}
              </li>
            ))}
            {filteredUncovered.length > 100 ? (
              <li className="text-xs text-muted">
                Showing first 100 of {filteredUncovered.length}. Export CSV for all uncovered products.
              </li>
            ) : null}
          </ul>
        )}
      </div>
    </div>
  );
}
