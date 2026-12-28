"use client";

import { useState, type KeyboardEvent } from "react";
import { statuses, type AuditSummary, type Evidence, type FeedIssue, type Product, type Status, type UncoveredProductEntry } from "@/lib/feed/types";
import type { AuditQuery, FindingGroup, FindingsPage, GroupCounts } from "@/lib/feed/worker-session";
import CoveragePanel from "./coverage-panel";
import FindingsTable from "./findings-table";
import SummaryCards from "./summary-cards";

export type ResultsTab = FindingGroup | "coverage";

interface AuditResultsProps {
  summary: AuditSummary;
  page: FindingsPage;
  candidateProducts: Record<string, Product>;
  uncoveredProducts: readonly UncoveredProductEntry[];
  issues: readonly FeedIssue[];
  availableReasonCodes: readonly string[];
  groupCounts: GroupCounts;
  textSummary: string;
  feedLabel?: string;
  query: AuditQuery;
  activeTab: ResultsTab;
  isQuerying: boolean;
  isDownloading: boolean;
  onTabChange: (tab: ResultsTab) => void;
  onQueryChange: (patch: Partial<AuditQuery>) => void;
  onDownloadCsv: () => void;
  onBackToFiles: () => void;
  onResetAll: () => void;
}

const SOURCE_FIELDS: readonly Evidence["sourceField"][] = [
  "offerId",
  "gtin",
  "brand",
  "mpn",
  "sku",
  "itemGroupId",
  "url",
];

export default function AuditResults({
  summary,
  page,
  candidateProducts,
  uncoveredProducts,
  issues,
  availableReasonCodes,
  groupCounts,
  textSummary,
  feedLabel,
  query,
  activeTab,
  isQuerying,
  isDownloading,
  onTabChange,
  onQueryChange,
  onDownloadCsv,
  onBackToFiles,
  onResetAll,
}: AuditResultsProps) {
  const [copyMessage, setCopyMessage] = useState<string>("");

  const tabs: ReadonlyArray<{ id: ResultsTab; label: string; count: number }> = [
    { id: "all", label: "All", count: groupCounts.all },
    { id: "direct", label: "Direct", count: groupCounts.direct },
    { id: "single_candidate", label: "Single Candidate", count: groupCounts.single_candidate },
    { id: "ambiguous_conflict", label: "Ambiguous & Conflicts", count: groupCounts.ambiguous_conflict },
    { id: "unmatched", label: "Unmatched", count: groupCounts.unmatched },
    { id: "input_errors", label: "Input Errors", count: groupCounts.input_errors },
    { id: "coverage", label: "Product Coverage", count: summary.products },
  ];

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(textSummary);
      setCopyMessage("Copied summary");
    } catch {
      setCopyMessage("Could not copy summary to clipboard");
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = tabs[(idx + 1) % tabs.length];
      if (next) {
        onTabChange(next.id);
        document.getElementById(`results-tab-${next.id}`)?.focus();
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
      if (prev) {
        onTabChange(prev.id);
        document.getElementById(`results-tab-${prev.id}`)?.focus();
      }
    }
  }

  return (
    <section aria-label="Audit results" className="mt-9 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-ink">Comparison results</h2>
          <p className="mt-1 text-xs text-muted">
            Exported CSV applies leading apostrophe (&apos;) text protection on formula-prefixed, leading-zero, and long numeric scalar cells.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopySummary}
            className="rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink hover:bg-slate-50"
          >
            Copy summary
          </button>
          <button
            type="button"
            disabled={isDownloading}
            onClick={onDownloadCsv}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {isDownloading ? "Preparing CSV…" : "Download CSV"}
          </button>
          <button
            type="button"
            onClick={onBackToFiles}
            className="rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink hover:bg-slate-50"
          >
            Back to files
          </button>
          <button
            type="button"
            onClick={onResetAll}
            className="rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-semibold text-accent hover:bg-slate-50"
          >
            Reset all
          </button>
        </div>
      </div>

      <div className="min-h-5 text-xs font-semibold text-accent" role="status" aria-live="polite">
        {copyMessage}
      </div>

      <SummaryCards summary={summary} issues={issues} feedLabel={feedLabel} />

      {issues.length > 0 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <h3 className="font-semibold">Input &amp; scope issues ({issues.length})</h3>
          <ul className="mt-2 space-y-1.5 text-xs">
            {issues.map((issue, idx) => (
              <li key={`${issue.code}-${idx}`}>
                <span className="font-mono font-semibold">{issue.code}</span>: {issue.message}{" "}
                <span className="text-amber-900">Next step: {issue.nextStep}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Finding groups"
          className="flex flex-wrap gap-2 border-b border-line pb-3"
        >
          {tabs.map((tab, idx) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`results-tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls="results-tabpanel"
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, idx)}
                className={
                  selected
                    ? "rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white"
                    : "rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-slate-50"
                }
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-semibold text-muted">
            Search findings
            <input
              type="search"
              role="searchbox"
              aria-label="Search findings"
              value={query.search ?? ""}
              onChange={(event) => onQueryChange({ search: event.target.value, page: 1 })}
              placeholder="Search review_id, Offer ID, GTIN, or reason"
              className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink"
            />
          </label>

          {activeTab !== "coverage" ? (
            <>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                Status
                <select
                  aria-label="Filter by status"
                  value={query.status ?? "ALL"}
                  onChange={(event) =>
                    onQueryChange({
                      status: event.target.value as Status | "ALL",
                      page: 1,
                    })
                  }
                  className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink"
                >
                  <option value="ALL">All statuses</option>
                  {statuses.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                Reason code
                <select
                  aria-label="Filter by reason code"
                  value={query.reasonCode ?? "ALL"}
                  onChange={(event) =>
                    onQueryChange({ reasonCode: event.target.value, page: 1 })
                  }
                  className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink"
                >
                  <option value="ALL">All reasons</option>
                  {availableReasonCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                Source field
                <select
                  aria-label="Filter by source field"
                  value={query.sourceField ?? "ALL"}
                  onChange={(event) =>
                    onQueryChange({
                      sourceField: event.target.value as Evidence["sourceField"] | "ALL",
                      page: 1,
                    })
                  }
                  className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink"
                >
                  <option value="ALL">All fields</option>
                  {SOURCE_FIELDS.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
        </div>

        <div
          id="results-tabpanel"
          role="tabpanel"
          aria-labelledby={`results-tab-${activeTab}`}
        >
          {activeTab === "coverage" ? (
            <CoveragePanel
              directOfferIds={summary.directOfferIds}
              uncoveredProducts={uncoveredProducts}
              searchQuery={query.search ?? ""}
            />
          ) : (
            <FindingsTable
              page={page}
              candidateProducts={candidateProducts}
              isLoading={isQuerying}
              onPageChange={(nextPage) => onQueryChange({ page: nextPage })}
              onClearFilters={() =>
                onQueryChange({
                  group: "all",
                  status: "ALL",
                  reasonCode: "ALL",
                  sourceField: "ALL",
                  search: "",
                  page: 1,
                })
              }
            />
          )}
        </div>
      </div>
    </section>
  );
}
