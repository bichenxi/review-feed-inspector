"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { canMeasure, createTracker, metricSource } from "@/lib/metrics";
import AuditResults, { type ResultsTab } from "@/components/results/audit-results";
import type {
  AuditSummary,
  FeedIssue,
  FeedSlot,
  ParseProductResult,
  ParseReviewResult,
  Product,
  ProductFormat,
  ReviewFormat,
  ScopeConfirmation,
  UncoveredProductEntry,
} from "@/lib/feed/types";
import type {
  AuditQuery,
  FindingsPage,
  GroupCounts,
  PreparedSlotSummary,
  PrepareSlotResult,
  SessionMode,
  WorkerRequest,
  WorkerResponse,
} from "@/lib/feed/worker-session";

const slots = {
  product: {
    title: "Product feed",
    formats: "RSS 2.0 XML, CSV or TSV",
    guidance:
      "Export your active catalog snapshot from Merchant Center or your feed app (include id, plus gtin, brand, mpn, item_group_id, link, sku where available).",
    accept: ".xml,.csv,.tsv",
  },
  reviews: {
    title: "Product reviews XML",
    formats: "Google Product Reviews XML 2.5 (or 2.4 read-only)",
    guidance:
      "Export your Product Reviews XML feed snapshot from your review aggregator or feed exporter (schema 2.5 recommended; 2.4 opens read-only).",
    accept: ".xml",
  },
} as const;

type SlotState = {
  file: Blob;
  mode: SessionMode;
  checking: boolean;
  result?: Omit<PrepareSlotResult, "parsedProduct" | "parsedReviews">;
};

type Pair = Partial<Record<FeedSlot, SlotState>>;

interface AuditViewData {
  summary: AuditSummary;
  page: FindingsPage;
  candidateProducts: Record<string, Product>;
  uncoveredProducts: readonly UncoveredProductEntry[];
  issues: readonly FeedIssue[];
  availableReasonCodes: readonly string[];
  groupCounts: GroupCounts;
  textSummary: string;
}

const DEFAULT_SCOPE: ScopeConfirmation = {
  sameMerchant: false,
  sameMarket: false,
  sameLanguage: false,
  feedLabel: "",
  mixedScopeReported: false,
};

const DEFAULT_QUERY: AuditQuery = {
  page: 1,
  pageSize: 50,
  group: "all",
  status: "ALL",
  reasonCode: "ALL",
  sourceField: "ALL",
  search: "",
};

function formatDisplayName(format: ProductFormat | ReviewFormat | null): string | null {
  switch (format) {
    case "rss_xml":
      return "RSS 2.0";
    case "csv":
      return "CSV";
    case "tsv":
      return "TSV";
    case "reviews_xml_2_5":
      return "Reviews XML 2.5";
    case "reviews_xml_2_4":
      return "Reviews XML 2.4 (read-only)";
    default:
      return null;
  }
}

function buildSlotStatusText(summary: PreparedSlotSummary, issues: readonly FeedIssue[]): string {
  const formatName = formatDisplayName(summary.format);
  if (summary.ok) {
    if (summary.slot === "product") {
      return `${formatName ?? "Product feed"} — ${summary.recordCount.toLocaleString("en-US")} product(s) ready`;
    }
    return `${formatName ?? "Reviews XML"} — ${summary.recordCount.toLocaleString("en-US")} review(s), ${(summary.relationCount ?? 0).toLocaleString("en-US")} relation(s) ready`;
  }
  const primaryIssue = issues[0]?.message ?? "Could not prepare this file.";
  return formatName ? `${formatName} — ${primaryIssue}` : primaryIssue;
}

function formatIssueLocation(issue: FeedIssue): string {
  const loc = issue.location;
  if (!loc) return "";
  const parts: string[] = [];
  if (loc.line !== undefined) parts.push(`line ${loc.line}`);
  if (loc.column !== undefined) parts.push(`col ${loc.column}`);
  if (loc.row !== undefined) parts.push(`row ${loc.row}`);
  if (loc.field) parts.push(`field "${loc.field}"`);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

// Keep controls disabled in exported HTML until React can handle input.
const subscribe = () => () => {};

export default function FilePair({ samples }: { samples: Record<FeedSlot, string> }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const [pair, setPair] = useState<Pair>({});
  const [demo, setDemo] = useState(false);
  const [scope, setScope] = useState<ScopeConfirmation>(DEFAULT_SCOPE);
  const [view, setView] = useState<"upload" | "results">("upload");
  const [auditStatus, setAuditStatus] = useState<"idle" | "running" | "error">("idle");
  const [auditErrorIssues, setAuditErrorIssues] = useState<readonly FeedIssue[]>([]);
  const [auditData, setAuditData] = useState<AuditViewData | null>(null);
  const [activeTab, setActiveTab] = useState<ResultsTab>("all");
  const [query, setQuery] = useState<AuditQuery>(DEFAULT_QUERY);
  const [isQuerying, setIsQuerying] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [metricsEnabled,setMetricsEnabled]=useState(false);
  const [tracker]=useState(()=>createTracker());
  const metricsAllowed=ready && canMeasure();
  const metricChoice=metricsAllowed ? (
    <label className="mt-4 flex items-start gap-2 text-sm text-muted"><input type="checkbox" checked={metricsEnabled} onChange={event=>{const on=event.target.checked && canMeasure();tracker.setEnabled(on);setMetricsEnabled(on)}} className="mt-1" /><span>Share anonymous feature-use counts (optional). Off by default. No files, filenames, IDs, or error details.</span></label>
  ) : null;

  const workers = useRef<{
    product?: Worker;
    reviews?: Worker;
    audit?: Worker;
  }>({});
  const parsedRef = useRef<{
    product?: ParseProductResult;
    reviews?: ParseReviewResult;
  }>({});
  const requestIds = useRef<{
    product: number;
    reviews: number;
    audit: number;
    download: number;
  }>({
    product: 0,
    reviews: 0,
    audit: 0,
    download: 0,
  });

  const inputRefs = useRef<Partial<Record<FeedSlot, HTMLInputElement | null>>>({});
  const runButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const activeWorkers = workers.current;
    const activeParsed = parsedRef.current;
    return () => {
      activeWorkers.product?.terminate();
      activeWorkers.reviews?.terminate();
      activeWorkers.audit?.terminate();
      delete activeParsed.product;
      delete activeParsed.reviews;
    };
  }, []);

  function invalidateAudit() {
    tracker.invalidateRun();
    workers.current.audit?.terminate();
    delete workers.current.audit;
    requestIds.current.audit += 1;
    requestIds.current.download += 1;
    setAuditStatus("idle");
    setAuditErrorIssues([]);
    setAuditData(null);
    setView("upload");
    setIsQuerying(false);
    setIsDownloading(false);
  }

  function clearSlotWorker(slot: FeedSlot) {
    workers.current[slot]?.terminate();
    delete workers.current[slot];
    requestIds.current[slot] += 1;
  }

  function clearSlot(slot: FeedSlot, restoreFocus = false) {
    tracker.clearInput();
    clearSlotWorker(slot);
    delete parsedRef.current[slot];
    invalidateAudit();
    setPair((current) => ({ ...current, [slot]: undefined }));
    setScope(DEFAULT_SCOPE);
    if (restoreFocus) {
      requestAnimationFrame(() => inputRefs.current[slot]?.focus());
    }
  }

  function resetAll() {
    tracker.clearInput();
    clearSlotWorker("product");
    clearSlotWorker("reviews");
    delete parsedRef.current.product;
    delete parsedRef.current.reviews;
    invalidateAudit();
    setPair({});
    setDemo(false);
    setScope(DEFAULT_SCOPE);
    setActiveTab("all");
    setQuery(DEFAULT_QUERY);
  }

  function prepareFile(slot: FeedSlot, file: Blob, mode: SessionMode) {
    clearSlotWorker(slot);
    delete parsedRef.current[slot];
    invalidateAudit();
    setScope(DEFAULT_SCOPE);

    const reqId = requestIds.current[slot];
    setPair((current) => ({
      ...current,
      [slot]: { file, mode, checking: true },
    }));

    try {
      const worker = new Worker(
        new URL("../../workers/audit.worker.ts", import.meta.url)
      );
      workers.current[slot] = worker;

      const failPrepare = () => {
        if (workers.current[slot] !== worker || requestIds.current[slot] !== reqId) {
          return;
        }
        clearSlotWorker(slot);
        setPair((current) => ({
          ...current,
          [slot]: {
            file,
            mode,
            checking: false,
            result: {
              ok: false,
              slot,
              mode,
              summary: {
                slot,
                mode,
                ok: false,
                format: null,
                recordCount: 0,
                ...(slot === "reviews"
                  ? { relationCount: 0, offerReferenceCount: 0, previewReviewIds: [] }
                  : {}),
                missingIdCount: 0,
                duplicateIdCount: 0,
                previewOfferIds: [],
                readOnlyWarning: false,
              },
              issues: [
                {
                  code: "READ_FAILED",
                  message: "Could not read this file. Choose it again.",
                  severity: "error",
                  nextStep: "Click Retry or choose the file again.",
                },
              ],
            },
          },
        }));
      };

      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (workers.current[slot] !== worker || data.requestId !== requestIds.current[slot]) {
          return;
        }
        if (data.type !== "prepared") {
          failPrepare();
          return;
        }
        clearSlotWorker(slot);

        if (slot === "product" && data.parsedProduct) {
          parsedRef.current.product = data.parsedProduct;
        } else if (slot === "reviews" && data.parsedReviews) {
          parsedRef.current.reviews = data.parsedReviews;
        }

        const { parsedProduct: _pp, parsedReviews: _pr, type: _t, requestId: _rid, ...safeResult } =
          data;
        void _pp;
        void _pr;
        void _t;
        void _rid;

        setPair((current) => ({
          ...current,
          [slot]: {
            file,
            mode,
            checking: false,
            result: safeResult,
          },
        }));
      };

      worker.onerror = failPrepare;
      worker.onmessageerror = failPrepare;

      const msg: WorkerRequest = {
        type: "prepare",
        requestId: reqId,
        slot,
        mode,
        file,
      };
      worker.postMessage(msg);
    } catch {
      clearSlotWorker(slot);
      setPair((current) => ({
        ...current,
        [slot]: {
          file,
          mode,
          checking: false,
          result: {
            ok: false,
            slot,
            mode,
            summary: {
              slot,
              mode,
              ok: false,
              format: null,
              recordCount: 0,
              ...(slot === "reviews"
                ? { relationCount: 0, offerReferenceCount: 0, previewReviewIds: [] }
                : {}),
              missingIdCount: 0,
              duplicateIdCount: 0,
              previewOfferIds: [],
              readOnlyWarning: false,
            },
            issues: [
              {
                code: "READ_FAILED",
                message: "Could not read this file. Choose it again.",
                severity: "error",
                nextStep: "Click Retry or choose the file again.",
              },
            ],
          },
        },
      }));
    }
  }

  function chooseLocal(slot: FeedSlot, file?: File) {
    if (!ready || !file) return;
    if (demo) {
      resetAll();
    }
    tracker.beginInput(metricSource(false));
    prepareFile(slot, file.slice(), "local");
  }

  function trySamples() {
    if (!ready) return;
    resetAll();
    setDemo(true);
    tracker.beginInput(metricSource(true));
    prepareFile("product", new Blob([samples.product]), "sample");
    prepareFile("reviews", new Blob([samples.reviews]), "sample");
  }

  const productReady = Boolean(pair.product?.result?.ok);
  const reviewsReady = Boolean(
    pair.reviews?.result?.ok &&
      !pair.reviews.result.summary.readOnlyWarning
  );
  useEffect(()=>{if(productReady && reviewsReady)tracker.inputReady()},[productReady,reviewsReady,tracker]);
  const scopeConfirmed =
    scope.sameMerchant &&
    scope.sameMarket &&
    scope.sameLanguage &&
    !scope.mixedScopeReported;
  const canRun =
    ready &&
    productReady &&
    reviewsReady &&
    scopeConfirmed &&
    auditStatus !== "running";

  function runComparison() {
    if (!canRun || !parsedRef.current.product || !parsedRef.current.reviews) {
      return;
    }

    workers.current.audit?.terminate();
    delete workers.current.audit;
    requestIds.current.audit += 1;
    requestIds.current.download += 1;
    const reqId = requestIds.current.audit;

    setAuditStatus("running");
    setAuditErrorIssues([]);
    const metricRun=tracker.beginRun(metricSource(demo));

    try {
      const worker = new Worker(
        new URL("../../workers/audit.worker.ts", import.meta.url)
      );
      workers.current.audit = worker;

      const handleWorkerFailure = () => {
        if (workers.current.audit !== worker || requestIds.current.audit !== reqId) {
          return;
        }
        tracker.outcome(metricRun,"audit_rejected");
        setAuditStatus("error");
        setAuditErrorIssues([
          {
            code: "READ_FAILED",
            message: "Comparison worker encountered an unexpected error.",
            severity: "error",
            nextStep: "Click Run comparison to retry.",
          },
        ]);
      };

      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (workers.current.audit !== worker) return;

        if (data.type === "downloadReady") {
          if (data.requestId !== requestIds.current.download) return;
          setIsDownloading(false);
          const url = URL.createObjectURL(data.blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = "review-feed-audit.csv";
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);
          tracker.outcome(metricRun,"report_download");
          return;
        }

        if (data.requestId !== requestIds.current.audit) return;

        if (data.type === "result") {
          if (!data.ok || !data.summary || !data.page) {
            tracker.outcome(metricRun,"audit_rejected");
            setAuditStatus("error");
            setAuditErrorIssues(data.issues);
            return;
          }
          setAuditStatus("idle");
          setAuditErrorIssues([]);
          setActiveTab("all");
          setQuery(DEFAULT_QUERY);
          setAuditData({
            summary: data.summary,
            page: data.page,
            candidateProducts: data.candidateProducts,
            uncoveredProducts: data.uncoveredProducts,
            issues: data.issues,
            availableReasonCodes: data.availableReasonCodes ?? [],
            groupCounts: data.groupCounts ?? {
              all: data.summary.relations,
              direct: data.summary.byStatus.EXACT_OFFER_ID,
              single_candidate:
                data.summary.byStatus.EXACT_GTIN_CANDIDATE +
                data.summary.byStatus.BRAND_MPN_CANDIDATE,
              ambiguous_conflict:
                data.summary.byStatus.AMBIGUOUS + data.summary.byStatus.CONFLICT,
              unmatched: data.summary.byStatus.UNMATCHED,
              input_errors: data.summary.byStatus.INPUT_ERROR,
            },
            textSummary: data.textSummary ?? "",
          });
          tracker.outcome(metricRun,"audit_complete");
          setView("results");
          return;
        }

        if (data.type === "queried") {
          setIsQuerying(false);
          setAuditData((prev) =>
            prev
              ? {
                  ...prev,
                  page: data.page,
                  candidateProducts: data.candidateProducts,
                }
              : prev
          );
          return;
        }

        if (data.type === "error") {
          setIsQuerying(false);
          setIsDownloading(false);
          setAuditStatus("error");
        }
      };

      worker.onerror = handleWorkerFailure;
      worker.onmessageerror = handleWorkerFailure;

      const msg: WorkerRequest = {
        type: "run",
        requestId: reqId,
        product: parsedRef.current.product,
        reviews: parsedRef.current.reviews,
        scope,
        pageSize: 50,
      };
      worker.postMessage(msg);
    } catch {
      tracker.outcome(metricRun,"audit_rejected");
      setAuditStatus("error");
      setAuditErrorIssues([
        {
          code: "READ_FAILED",
          message: "Could not start comparison worker.",
          severity: "error",
          nextStep: "Retry running the comparison.",
        },
      ]);
    }
  }

  function cancelAuditRun() {
    tracker.invalidateRun();
    workers.current.audit?.terminate();
    delete workers.current.audit;
    requestIds.current.audit += 1;
    requestIds.current.download += 1;
    setAuditStatus("idle");
    requestAnimationFrame(() => runButtonRef.current?.focus());
  }

  function sendQuery(nextQuery: AuditQuery) {
    const worker = workers.current.audit;
    if (!worker) return;
    requestIds.current.audit += 1;
    const reqId = requestIds.current.audit;
    setIsQuerying(true);
    const msg: WorkerRequest = {
      type: "query",
      requestId: reqId,
      query: nextQuery,
    };
    worker.postMessage(msg);
  }

  function handleTabChange(nextTab: ResultsTab) {
    setActiveTab(nextTab);
    if (nextTab === "coverage") {
      return;
    }
    const nextQuery: AuditQuery = {
      ...query,
      group: nextTab,
      page: 1,
    };
    setQuery(nextQuery);
    sendQuery(nextQuery);
  }

  function handleQueryChange(patch: Partial<AuditQuery>) {
    const nextQuery: AuditQuery = {
      ...query,
      ...patch,
    };
    setQuery(nextQuery);
    if (activeTab !== "coverage") {
      sendQuery(nextQuery);
    }
  }

  function handleDownloadCsv() {
    const worker = workers.current.audit;
    if (!worker) return;
    requestIds.current.download += 1;
    const reqId = requestIds.current.download;
    setIsDownloading(true);
    const msg: WorkerRequest = {
      type: "download",
      requestId: reqId,
    };
    worker.postMessage(msg);
  }

  function handleBackToFiles() {
    setView("upload");
    requestAnimationFrame(() => runButtonRef.current?.focus());
  }

  if (view === "results" && auditData) {
    return (
      <>
      {metricChoice}
      <AuditResults
        summary={auditData.summary}
        page={auditData.page}
        candidateProducts={auditData.candidateProducts}
        uncoveredProducts={auditData.uncoveredProducts}
        issues={auditData.issues}
        availableReasonCodes={auditData.availableReasonCodes}
        groupCounts={auditData.groupCounts}
        textSummary={auditData.textSummary}
        feedLabel={scope.feedLabel?.trim() || undefined}
        query={query}
        activeTab={activeTab}
        isQuerying={isQuerying}
        isDownloading={isDownloading}
        onTabChange={handleTabChange}
        onQueryChange={handleQueryChange}
        onDownloadCsv={handleDownloadCsv}
        onBackToFiles={handleBackToFiles}
        onResetAll={resetAll}
      />
      </>
    );
  }

  return (
    <section aria-label="File checks" className="mt-9">
      {metricChoice}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {demo ? "Sample files" : "Your files"}
        </h2>
        <div className="flex gap-5 text-sm font-semibold text-accent">
          {(pair.product || pair.reviews || auditData) && (
            <button type="button" onClick={resetAll} className="hover:underline">
              Reset all
            </button>
          )}
          {!demo && (
            <button
              type="button"
              disabled={!ready}
              onClick={trySamples}
              className="hover:underline disabled:opacity-50"
            >
              Try sample files
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {(["product", "reviews"] as const).map((slot, index) => {
          const { title, formats, guidance, accept } = slots[slot];
          const current = pair[slot];
          const result = current?.result;
          const summary = result?.summary;
          const issues = result?.issues ?? [];
          const hasReadFailed = issues.some((issue) => issue.code === "READ_FAILED");
          const previewIds =
            slot === "product"
              ? summary?.previewOfferIds ?? []
              : summary?.previewReviewIds?.length
                ? summary.previewReviewIds
                : summary?.previewOfferIds ?? [];

          return (
            <section
              key={slot}
              aria-label={title}
              className="flex flex-col justify-between rounded-2xl border border-line bg-white p-5 shadow-xs sm:p-6"
            >
              <div>
                <h3 className="flex items-center gap-3 font-semibold">
                  <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-muted">
                    0{index + 1}
                  </span>
                  {title}
                </h3>
                <p className="mt-2 mb-4 text-xs leading-5 text-muted">{guidance}</p>
              </div>

              <div
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  chooseLocal(slot, event.dataTransfer.files[0]);
                }}
                className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center focus-within:border-accent"
              >
                {current ? (
                  current.checking ? (
                    <>
                      <p role="status" className="text-sm font-medium text-muted">
                        Checking…
                      </p>
                      <button
                        type="button"
                        onClick={() => (demo ? resetAll() : clearSlot(slot, true))}
                        className="text-sm font-semibold underline"
                      >
                        Cancel
                      </button>
                    </>
                  ) : result && summary ? (
                    <div className="w-full space-y-3 text-left">
                      <p
                        role="status"
                        className={
                          result.ok
                            ? "text-sm font-semibold text-accent"
                            : "text-sm font-semibold text-red-800"
                        }
                      >
                        {buildSlotStatusText(summary, issues)}
                      </p>

                      {summary.format !== null ? (
                        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-line bg-white p-2.5 text-xs">
                          <div>
                            <dt className="inline text-muted">
                              {slot === "product" ? "Products: " : "Reviews: "}
                            </dt>
                            <dd className="inline font-semibold text-ink">
                              {summary.recordCount.toLocaleString("en-US")}
                            </dd>
                          </div>
                          {slot === "reviews" ? (
                            <>
                              <div>
                                <dt className="inline text-muted">Relations: </dt>
                                <dd className="inline font-semibold text-ink">
                                  {(summary.relationCount ?? 0).toLocaleString("en-US")}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline text-muted">Offer refs: </dt>
                                <dd className="inline font-semibold text-ink">
                                  {(summary.offerReferenceCount ?? 0).toLocaleString("en-US")}
                                </dd>
                              </div>
                            </>
                          ) : null}
                          <div>
                            <dt className="inline text-muted">Missing IDs: </dt>
                            <dd className="inline font-semibold text-ink">
                              {summary.missingIdCount}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline text-muted">Duplicates: </dt>
                            <dd className="inline font-semibold text-ink">
                              {summary.duplicateIdCount}
                            </dd>
                          </div>
                        </dl>
                      ) : null}

                      {previewIds.length > 0 ? (
                        <p className="text-xs text-muted">
                          Sample IDs:{" "}
                          <span className="font-mono text-ink">
                            {previewIds.join(", ")}
                          </span>
                        </p>
                      ) : null}

                      {issues.length > 0 ? (
                        <ul className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
                          {issues.slice(0, 4).map((issue, idx) => (
                            <li key={`${issue.code}-${idx}`}>
                              <span className="font-mono font-semibold">{issue.code}</span>
                              {formatIssueLocation(issue)}: {issue.nextStep}
                            </li>
                          ))}
                          {issues.length > 4 ? (
                            <li>And {issues.length - 4} more issue(s).</li>
                          ) : null}
                        </ul>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-4 pt-1">
                        <button
                          type="button"
                          onClick={() => (demo ? resetAll() : clearSlot(slot, true))}
                          className="text-sm font-semibold underline"
                        >
                          {demo ? "Clear samples" : "Clear file"}
                        </button>
                        {!demo && hasReadFailed ? (
                          <button
                            type="button"
                            onClick={() => prepareFile(slot, current.file, current.mode)}
                            className="text-sm font-semibold text-accent underline"
                          >
                            Retry
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null
                ) : (
                  <>
                    <svg
                      width="30"
                      height="30"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
                    </svg>
                    <p className="text-sm text-muted">Drop {formats} here</p>
                    <label className="relative cursor-pointer rounded-lg bg-ink px-5 py-2.5 text-sm font-semibold text-white focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-4 hover:bg-slate-700">
                      Choose file
                      <input
                        ref={(el) => {
                          inputRefs.current[slot] = el;
                        }}
                        disabled={!ready}
                        type="file"
                        className="sr-only"
                        accept={accept}
                        aria-label={title}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = "";
                          chooseLocal(slot, file);
                        }}
                      />
                    </label>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <section
        aria-label="Scope confirmation"
        className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-xs sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-ink">
              Confirm snapshot scope before comparing
            </h3>
            <p className="text-xs text-muted">
              Both snapshots must come from the same merchant account, target market, feed label, and language. Replacing either file resets this confirmation.
            </p>
            <div className="flex flex-wrap gap-x-6 gap-y-2.5 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scope.sameMerchant}
                  onChange={(event) =>
                    setScope((prev) => ({ ...prev, sameMerchant: event.target.checked }))
                  }
                />
                Same merchant
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scope.sameMarket}
                  onChange={(event) =>
                    setScope((prev) => ({ ...prev, sameMarket: event.target.checked }))
                  }
                />
                Same market and feed label
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scope.sameLanguage}
                  onChange={(event) =>
                    setScope((prev) => ({ ...prev, sameLanguage: event.target.checked }))
                  }
                />
                Same language
              </label>
              <label className="flex items-center gap-2 text-amber-900">
                <input
                  type="checkbox"
                  checked={Boolean(scope.mixedScopeReported)}
                  onChange={(event) =>
                    setScope((prev) => ({
                      ...prev,
                      mixedScopeReported: event.target.checked,
                    }))
                  }
                />
                Mixed markets or languages
              </label>
            </div>
          </div>

          <label className="flex w-full flex-col gap-1 text-xs font-semibold text-muted sm:w-56">
            Feed label (optional)
            <input
              type="text"
              value={scope.feedLabel ?? ""}
              onChange={(event) =>
                setScope((prev) => ({ ...prev, feedLabel: event.target.value }))
              }
              placeholder="e.g. US / en"
              className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink"
            />
          </label>
        </div>

        {scope.mixedScopeReported ? (
          <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950">
            Mixed markets or languages detected. Please split both snapshots by merchant, market, and language before comparing.
          </p>
        ) : null}

        {auditErrorIssues.length > 0 ? (
          <ul className="mt-4 space-y-1 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {auditErrorIssues.map((issue, idx) => (
              <li key={`${issue.code}-${idx}`}>
                <span className="font-mono font-semibold">{issue.code}</span>: {issue.message}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-4">
          <button
            ref={runButtonRef}
            type="button"
            disabled={!canRun}
            onClick={runComparison}
            className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Run comparison
          </button>

          {auditStatus === "running" ? (
            <div className="flex items-center gap-3 text-sm">
              <span role="status" className="font-medium text-muted">
                Running comparison…
              </span>
              <button
                type="button"
                onClick={cancelAuditRun}
                className="font-semibold underline"
              >
                Cancel
              </button>
            </div>
          ) : null}

          {auditData ? (
            <button
              type="button"
              onClick={() => setView("results")}
              className="text-sm font-semibold text-accent underline"
            >
              View last results
            </button>
          ) : null}
        </div>
      </section>

      <p className="mt-5 text-center text-sm leading-6 text-muted">
        Files stay in your browser. No uploads or sign-in. Up to 20 MB per file.
      </p>
    </section>
  );
}
