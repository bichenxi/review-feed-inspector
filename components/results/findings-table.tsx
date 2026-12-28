"use client";

import { Fragment, useState } from "react";
import { getNextStepForFinding } from "@/lib/feed/report";
import type { Evidence, Finding, Product, Status } from "@/lib/feed/types";
import type { FindingsPage } from "@/lib/feed/worker-session";

interface FindingsTableProps {
  page: FindingsPage;
  candidateProducts: Record<string, Product>;
  isLoading: boolean;
  onPageChange: (nextPage: number) => void;
  onClearFilters: () => void;
}

const STATUS_BADGE_CLASSES: Record<Status, string> = {
  EXACT_OFFER_ID: "border-emerald-200 bg-emerald-50 text-emerald-900",
  EXACT_GTIN_CANDIDATE: "border-teal-200 bg-teal-50 text-teal-900",
  BRAND_MPN_CANDIDATE: "border-sky-200 bg-sky-50 text-sky-900",
  AMBIGUOUS: "border-amber-300 bg-amber-50 text-amber-900",
  CONFLICT: "border-red-200 bg-red-50 text-red-900",
  UNMATCHED: "border-slate-300 bg-slate-100 text-slate-800",
  INPUT_ERROR: "border-rose-300 bg-rose-50 text-rose-900",
};

function formatEvidenceSummary(evidence: readonly Evidence[]): string {
  if (evidence.length === 0) return "No matching evidence";
  return evidence
    .slice(0, 3)
    .map((ev) => {
      const xform = ev.transform ? ` (${ev.transform})` : "";
      return `${ev.sourceField}: ${ev.raw}${xform}`;
    })
    .join(" · ");
}

function rowKey(finding: Finding): string {
  return `${finding.reviewId}:${finding.productIndex}`;
}

export default function FindingsTable({
  page,
  candidateProducts,
  isLoading,
  onPageChange,
  onClearFilters,
}: FindingsTableProps) {
  const [selectedKey, setSelectedKey] = useState<string | null | undefined>(undefined);

  const itemKeys = page.items.map(rowKey);
  const effectiveExpandedKey =
    selectedKey === null
      ? null
      : selectedKey !== undefined && itemKeys.includes(selectedKey)
        ? selectedKey
        : (itemKeys[0] ?? null);

  if (page.items.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-white p-8 text-center">
        <p className="text-sm font-medium text-ink">
          No findings match the current tab or filter criteria.
        </p>
        <p className="mt-1 text-xs text-muted">
          Adjust your search query or reset filters to view other review-product relations.
        </p>
        <button
          type="button"
          onClick={onClearFilters}
          className="mt-4 rounded-lg border border-line bg-slate-50 px-4 py-2 text-sm font-semibold text-ink hover:bg-slate-100"
        >
          Clear filters
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-slate-50 text-xs uppercase tracking-wide text-muted">
              <th scope="col" className="px-3 py-3 font-semibold">review_id</th>
              <th scope="col" className="px-3 py-3 font-semibold">product_index</th>
              <th scope="col" className="px-3 py-3 font-semibold">status</th>
              <th scope="col" className="px-3 py-3 font-semibold">evidence</th>
              <th scope="col" className="px-3 py-3 font-semibold">candidates</th>
              <th scope="col" className="px-3 py-3 font-semibold">reasons</th>
              <th scope="col" className="px-3 py-3 font-semibold">next_step</th>
              <th scope="col" className="px-3 py-3 font-semibold">Details</th>
            </tr>
          </thead>
          <tbody className={isLoading ? "opacity-60" : undefined}>
            {page.items.map((finding) => {
              const key = rowKey(finding);
              const isExpanded = effectiveExpandedKey === key;
              const detailPanelId = `detail-${finding.reviewId}-${finding.productIndex}`;
              const nextStep = getNextStepForFinding(finding);

              return (
                <Fragment key={key}>
                  <tr className="border-b border-line align-top">
                    <td className="px-3 py-3 font-mono text-xs font-semibold text-ink">
                      {finding.reviewId}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-muted">
                      {finding.productIndex + 1}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASSES[finding.status]}`}
                      >
                        {finding.status}
                      </span>
                    </td>
                    <td className="max-w-[220px] px-3 py-3 text-xs text-ink">
                      {formatEvidenceSummary(finding.evidence)}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-ink">
                      {finding.candidateOfferIds.length > 0
                        ? candidatePreview(finding.candidateOfferIds)
                        : "—"}
                    </td>
                    <td className="max-w-[180px] px-3 py-3 font-mono text-xs text-muted">
                      {finding.reasonCodes.length > 0
                        ? finding.reasonCodes.join(", ")
                        : "—"}
                    </td>
                    <td className="max-w-[220px] px-3 py-3 text-xs text-muted">
                      {nextStep}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={detailPanelId}
                        onClick={() =>
                          setSelectedKey(isExpanded ? null : key)
                        }
                        className="rounded-md border border-line bg-slate-50 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-slate-100"
                      >
                        {isExpanded ? "Hide details" : "Details"}
                      </button>
                    </td>
                  </tr>
                  {isExpanded ? (
                    <tr id={detailPanelId} className="border-b border-line bg-slate-50/70">
                      <td colSpan={8} className="p-4">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div className="rounded-lg border border-line bg-white p-3.5">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-muted">
                              Review relation fields ({finding.reviewId} · product #{finding.productIndex + 1})
                            </h4>
                            <dl className="mt-2.5 space-y-1.5 text-xs">
                              <div>
                                <dt className="inline font-semibold text-ink">offer_ids: </dt>
                                <dd className="inline font-mono text-muted">
                                  {finding.relationSnapshot?.offerIds.length
                                    ? finding.relationSnapshot.offerIds.join(", ")
                                    : "—"}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-ink">gtins: </dt>
                                <dd className="inline font-mono text-muted">
                                  {finding.relationSnapshot?.gtins.length
                                    ? finding.relationSnapshot.gtins.join(", ")
                                    : "—"}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-ink">brands: </dt>
                                <dd className="inline font-mono text-muted">
                                  {finding.relationSnapshot?.brands.length
                                    ? finding.relationSnapshot.brands.join(", ")
                                    : "—"}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-ink">mpns: </dt>
                                <dd className="inline font-mono text-muted">
                                  {finding.relationSnapshot?.mpns.length
                                    ? finding.relationSnapshot.mpns.join(", ")
                                    : "—"}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-ink">skus: </dt>
                                <dd className="inline font-mono text-muted">
                                  {finding.relationSnapshot?.skus.length
                                    ? finding.relationSnapshot.skus.join(", ")
                                    : "—"}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-ink">item_group_ids: </dt>
                                <dd className="inline font-mono text-muted">
                                  {finding.relationSnapshot?.itemGroupIds.length
                                    ? finding.relationSnapshot.itemGroupIds.join(", ")
                                    : "—"}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-ink">product_url: </dt>
                                <dd className="inline break-all font-mono text-muted">
                                  {finding.relationSnapshot?.productUrl ?? "—"}
                                </dd>
                              </div>
                            </dl>
                            {finding.evidence.length > 0 ? (
                              <div className="mt-3 border-t border-line pt-2.5">
                                <p className="text-xs font-semibold text-ink">Evaluated evidence</p>
                                <ul className="mt-1 space-y-1 text-xs text-muted">
                                  {finding.evidence.map((ev, idx) => (
                                    <li key={`${ev.sourceField}-${idx}`} className="font-mono">
                                      {ev.sourceField}: &quot;{ev.raw}&quot;
                                      {ev.transform ? ` [${ev.transform}]` : ""}
                                      {ev.comparedValue ? ` -> "${ev.comparedValue}"` : ""}
                                      {ev.candidateOfferIds.length > 0
                                        ? ` => ${candidatePreview(ev.candidateOfferIds)}`
                                        : " => no hit"}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                          </div>

                          <div className="rounded-lg border border-line bg-white p-3.5">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-muted">
                              Matched / candidate product fields ({finding.candidateOfferIds.length})
                              {finding.candidateOfferIds.length > 50 && " · First 50 shown. Download CSV for all IDs."}
                            </h4>
                            {finding.candidateOfferIds.length === 0 ? (
                              <p className="mt-2.5 text-xs text-muted">
                                No candidate products found in the product feed.
                              </p>
                            ) : (
                              <div className="mt-2.5 space-y-3">
                                {finding.candidateOfferIds.slice(0, 50).map((offerId) => {
                                  const prod = candidateProducts[offerId];
                                  return (
                                    <div
                                      key={offerId}
                                      className="rounded border border-line bg-slate-50/70 p-2.5 text-xs"
                                    >
                                      <p className="font-mono font-bold text-ink">
                                        id: {offerId}
                                      </p>
                                      {prod ? (
                                        <dl className="mt-1 space-y-0.5 text-muted">
                                          <div>
                                            <dt className="inline font-semibold text-ink">gtin: </dt>
                                            <dd className="inline font-mono">
                                              {prod.gtins.length ? prod.gtins.join(", ") : "—"}
                                            </dd>
                                          </div>
                                          <div>
                                            <dt className="inline font-semibold text-ink">brand: </dt>
                                            <dd className="inline font-mono">{prod.brand ?? "—"}</dd>
                                          </div>
                                          <div>
                                            <dt className="inline font-semibold text-ink">mpn: </dt>
                                            <dd className="inline font-mono">{prod.mpn ?? "—"}</dd>
                                          </div>
                                          <div>
                                            <dt className="inline font-semibold text-ink">sku: </dt>
                                            <dd className="inline font-mono">{prod.sku ?? "—"}</dd>
                                          </div>
                                          <div>
                                            <dt className="inline font-semibold text-ink">item_group_id: </dt>
                                            <dd className="inline font-mono">
                                              {prod.itemGroupId ?? "—"}
                                            </dd>
                                          </div>
                                          <div>
                                            <dt className="inline font-semibold text-ink">link: </dt>
                                            <dd className="inline break-all font-mono">
                                              {prod.link ?? "—"}
                                            </dd>
                                          </div>
                                        </dl>
                                      ) : (
                                        <p className="mt-1 text-muted">
                                          Candidate details unavailable on this page.
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {page.totalPages > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted">
            Page {page.page} of {page.totalPages} ({page.total.toLocaleString("en-US")} findings)
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page.page <= 1 || isLoading}
              onClick={() => onPageChange(page.page - 1)}
              className="rounded-lg border border-line bg-white px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page.page >= page.totalPages || isLoading}
              onClick={() => onPageChange(page.page + 1)}
              className="rounded-lg border border-line bg-white px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function candidatePreview(ids: readonly string[]) {
  return ids.length > 5 ? ids.slice(0, 5).join(", ") + " … (" + ids.length + " total)" : ids.join(", ");
}
