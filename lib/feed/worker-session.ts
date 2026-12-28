import { buildProductIndex } from "./index";
import { auditFeeds } from "./match";
import { parseProductFeed } from "./parse-product";
import { parseReviewFeed } from "./parse-review";
import { errors as preflightErrors, readAndDecodeUtf8, type PreflightErrorCode } from "./preflight";
import { buildCsvReport, buildTextSummary } from "./report";
import type {
  AuditResult,
  AuditSummary,
  Evidence,
  FeedIssue,
  FeedSlot,
  Finding,
  ParseProductResult,
  ParseReviewResult,
  Product,
  ProductFormat,
  ReviewFormat,
  ScopeConfirmation,
  Status,
  UncoveredProductEntry,
} from "./types";

export type SessionMode = "local" | "sample";

export type FindingGroup =
  | "all"
  | "direct"
  | "single_candidate"
  | "ambiguous_conflict"
  | "unmatched"
  | "input_errors";

export type GroupCounts = Record<FindingGroup, number>;

export interface PreparedSlotSummary {
  slot: FeedSlot;
  mode: SessionMode;
  ok: boolean;
  format: ProductFormat | ReviewFormat | null;
  recordCount: number;
  relationCount?: number;
  offerReferenceCount?: number;
  missingIdCount: number;
  duplicateIdCount: number;
  previewOfferIds: readonly string[];
  previewReviewIds?: readonly string[];
  readOnlyWarning: boolean;
}

export interface PrepareSlotResult {
  ok: boolean;
  slot: FeedSlot;
  mode: SessionMode;
  summary: PreparedSlotSummary;
  parsedProduct?: ParseProductResult;
  parsedReviews?: ParseReviewResult;
  issues: readonly FeedIssue[];
}

export interface AuditQuery {
  page?: number;
  pageSize?: number;
  group?: FindingGroup;
  status?: Status | "ALL";
  reasonCode?: string;
  sourceField?: Evidence["sourceField"] | "ALL";
  search?: string;
}

export interface FindingsPage {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: readonly Finding[];
}

export interface AuditSession {
  audit: AuditResult;
  scope: ScopeConfirmation;
  readOnly24: boolean;
  textSummary: string;
  availableReasonCodes: readonly string[];
  groupCounts: GroupCounts;
}

export interface RunAuditSessionInput {
  product: ParseProductResult;
  reviews: ParseReviewResult;
  scope: ScopeConfirmation;
  pageSize?: number;
}

export interface RunAuditSessionResult {
  ok: boolean;
  readOnly24: boolean;
  summary?: AuditSummary;
  page?: FindingsPage;
  candidateProducts: Record<string, Product>;
  uncoveredProducts: readonly UncoveredProductEntry[];
  issues: readonly FeedIssue[];
  availableReasonCodes?: readonly string[];
  groupCounts?: GroupCounts;
  textSummary?: string;
  session?: AuditSession;
}

export interface QueryAuditSessionResult {
  page: FindingsPage;
  candidateProducts: Record<string, Product>;
}

function getPreflightNextStep(code: PreflightErrorCode): string {
  switch (code) {
    case "EMPTY":
      return "Choose a non-empty UTF-8 feed file.";
    case "TOO_LARGE":
      return "Split the snapshot by market or category so each file is at most 20 MB.";
    case "ENCODING":
      return "Re-export the file as plain UTF-8 text without NUL bytes or non-UTF-8 encoding declarations.";
    case "UNSAFE_XML":
      return "Remove <!DOCTYPE> and <!ENTITY> declarations and export plain XML.";
    case "READ_FAILED":
      return "Click Retry or choose the file again.";
  }
}

function collectPreviewIds(values: Iterable<string>, limit = 5): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (!seen.has(val)) {
      seen.add(val);
      out.push(val);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export async function prepareSlot(
  slot: FeedSlot,
  file: Blob,
  mode: SessionMode
): Promise<PrepareSlotResult> {
  const decoded = await readAndDecodeUtf8(file);
  if (!decoded.ok) {
    const issue: FeedIssue = {
      code: decoded.code,
      message: preflightErrors[decoded.code],
      severity: "error",
      nextStep: getPreflightNextStep(decoded.code),
    };
    return {
      ok: false,
      slot,
      mode,
      summary: {
        slot,
        mode,
        ok: false,
        format: null,
        recordCount: 0,
        ...(slot === "reviews" ? { relationCount: 0, offerReferenceCount: 0, previewReviewIds: [] } : {}),
        missingIdCount: 0,
        duplicateIdCount: 0,
        previewOfferIds: [],
        readOnlyWarning: false,
      },
      issues: [issue],
    };
  }

  if (slot === "product") {
    const parsed = parseProductFeed(decoded.text);
    const hasBlockingError =
      parsed.format === null ||
      parsed.products.length === 0 ||
      parsed.issues.some((issue) => issue.severity === "error");

    return {
      ok: !hasBlockingError,
      slot: "product",
      mode,
      summary: {
        slot: "product",
        mode,
        ok: !hasBlockingError,
        format: parsed.format,
        recordCount: parsed.products.length,
        missingIdCount: parsed.missingFieldCounts.id,
        duplicateIdCount: parsed.duplicateIdCount,
        previewOfferIds: parsed.previewOfferIds,
        readOnlyWarning: false,
      },
      parsedProduct: parsed,
      issues: parsed.issues,
    };
  }

  const parsed = parseReviewFeed(decoded.text);
  let relationCount = 0;
  let offerReferenceCount = 0;
  const offerPreviewSource: string[] = [];
  const reviewPreviewSource: string[] = [];

  for (const review of parsed.reviews) {
    if (reviewPreviewSource.length < 5) {
      reviewPreviewSource.push(review.reviewId);
    }
    for (const rel of review.relations) {
      relationCount += 1;
      offerReferenceCount += rel.offerIds.length;
      if (offerPreviewSource.length < 5) {
        for (const id of rel.offerIds) {
          offerPreviewSource.push(id);
        }
      }
    }
  }

  const missingIdCount = parsed.issues.filter(
    (issue) => issue.code === "MISSING_REQUIRED_FIELD"
  ).length;
  const duplicateIdCount = parsed.issues.filter(
    (issue) => issue.code === "DUPLICATE_REVIEW_ID"
  ).length;

  const hasBlockingError =
    parsed.format === null ||
    parsed.readOnlyWarning ||
    parsed.reviews.length === 0 ||
    relationCount === 0 ||
    parsed.issues.some((issue) => issue.severity === "error");

  return {
    ok: !hasBlockingError,
    slot: "reviews",
    mode,
    summary: {
      slot: "reviews",
      mode,
      ok: !hasBlockingError,
      format: parsed.format,
      recordCount: parsed.reviews.length,
      relationCount,
      offerReferenceCount,
      missingIdCount,
      duplicateIdCount,
      previewOfferIds: collectPreviewIds(offerPreviewSource, 5),
      previewReviewIds: collectPreviewIds(reviewPreviewSource, 5),
      readOnlyWarning: parsed.readOnlyWarning,
    },
    parsedReviews: parsed,
    issues: parsed.issues,
  };
}

function matchesGroup(status: Status, group: FindingGroup): boolean {
  switch (group) {
    case "all":
      return true;
    case "direct":
      return status === "EXACT_OFFER_ID";
    case "single_candidate":
      return status === "EXACT_GTIN_CANDIDATE" || status === "BRAND_MPN_CANDIDATE";
    case "ambiguous_conflict":
      return status === "AMBIGUOUS" || status === "CONFLICT";
    case "unmatched":
      return status === "UNMATCHED";
    case "input_errors":
      return status === "INPUT_ERROR";
  }
}

function matchesSearch(
  finding: Finding,
  needle: string,
  allCandidateProducts: Record<string, Product>
): boolean {
  if (finding.reviewId.toLowerCase().includes(needle)) return true;
  for (const id of finding.candidateOfferIds) {
    if (id.toLowerCase().includes(needle)) return true;
    const prod = allCandidateProducts[id];
    if (prod) {
      if (prod.offerId.toLowerCase().includes(needle)) return true;
      if (prod.brand?.toLowerCase().includes(needle)) return true;
      if (prod.mpn?.toLowerCase().includes(needle)) return true;
      if (prod.sku?.toLowerCase().includes(needle)) return true;
      if (prod.itemGroupId?.toLowerCase().includes(needle)) return true;
      if (prod.gtins.some((g) => g.toLowerCase().includes(needle))) return true;
    }
  }
  for (const code of finding.reasonCodes) {
    if (code.toLowerCase().includes(needle)) return true;
  }
  for (const ev of finding.evidence) {
    if (ev.raw.toLowerCase().includes(needle)) return true;
    if (ev.comparedValue?.toLowerCase().includes(needle)) return true;
  }
  const snap = finding.relationSnapshot;
  if (snap) {
    if (snap.offerIds.some((v) => v.toLowerCase().includes(needle))) return true;
    if (snap.gtins.some((v) => v.toLowerCase().includes(needle))) return true;
    if (snap.brands.some((v) => v.toLowerCase().includes(needle))) return true;
    if (snap.mpns.some((v) => v.toLowerCase().includes(needle))) return true;
    if (snap.skus.some((v) => v.toLowerCase().includes(needle))) return true;
    if (snap.itemGroupIds.some((v) => v.toLowerCase().includes(needle))) return true;
    if (snap.productUrl?.toLowerCase().includes(needle)) return true;
  }
  return false;
}

function sliceCandidateProducts(
  items: readonly Finding[],
  allCandidates: Record<string, Product>
): Record<string, Product> {
  const subset: Record<string, Product> = {};
  for (const item of items) {
    for (const offerId of item.candidateOfferIds) {
      const prod = allCandidates[offerId];
      if (prod && subset[offerId] === undefined) {
        subset[offerId] = prod;
      }
    }
  }
  return subset;
}

export function queryAuditSession(
  session: AuditSession,
  query: AuditQuery = {}
): QueryAuditSessionResult {
  const group: FindingGroup = query.group ?? "all";
  const statusFilter = query.status ?? "ALL";
  const reasonCodeFilter = query.reasonCode && query.reasonCode !== "ALL" ? query.reasonCode : undefined;
  const sourceFieldFilter = query.sourceField && query.sourceField !== "ALL" ? query.sourceField : undefined;
  const searchNeedle = query.search?.trim().toLowerCase() ?? "";

  const filtered = session.audit.findings.filter((finding) => {
    if (!matchesGroup(finding.status, group)) return false;
    if (statusFilter !== "ALL" && finding.status !== statusFilter) return false;
    if (reasonCodeFilter && !finding.reasonCodes.includes(reasonCodeFilter)) return false;
    if (
      sourceFieldFilter &&
      !finding.evidence.some((ev) => ev.sourceField === sourceFieldFilter)
    ) {
      return false;
    }
    if (searchNeedle && !matchesSearch(finding, searchNeedle, session.audit.candidateProducts)) {
      return false;
    }
    return true;
  });

  const pageSize = Math.max(1, query.pageSize ?? 50);
  const total = filtered.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const requestedPage = query.page ?? 1;
  const page = totalPages === 0 ? 1 : Math.min(Math.max(1, requestedPage), totalPages);
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    page: {
      page,
      pageSize,
      total,
      totalPages,
      items,
    },
    candidateProducts: sliceCandidateProducts(items, session.audit.candidateProducts),
  };
}

export function runAuditSession(input: RunAuditSessionInput): RunAuditSessionResult {
  const { product, reviews, scope } = input;
  const pageSize = Math.max(1, input.pageSize ?? 50);
  const readOnly24 = Boolean(
    reviews.readOnlyWarning || reviews.format === "reviews_xml_2_4"
  );

  const blockingIssues: FeedIssue[] = [];
  if (scope.mixedScopeReported) {
    blockingIssues.push({
      code: "SCOPE_MISMATCH",
      message:
        "Mixed market, language, or feed label snapshots cannot be compared in a single audit.",
      severity: "error",
      nextStep:
        "Split both snapshots by merchant, market, language, and feed label before running a comparison.",
    });
  }
  if (!scope.sameMerchant || !scope.sameMarket || !scope.sameLanguage) {
    blockingIssues.push({
      code: "SCOPE_NOT_CONFIRMED",
      message:
        "Comparison scope is not confirmed for matching merchant, market, and language.",
      severity: "error",
      nextStep:
        "Confirm that both snapshots share the same merchant, market, and language.",
    });
  }

  for (const issue of product.issues) {
    if (issue.severity === "error") {
      blockingIssues.push(issue);
    }
  }
  for (const issue of reviews.issues) {
    if (issue.severity === "error" || issue.code === "LEGACY_2_4_READ_ONLY") {
      blockingIssues.push(issue);
    }
  }

  if (
    readOnly24 ||
    blockingIssues.length > 0 ||
    product.format === null ||
    product.products.length === 0 ||
    reviews.format === null ||
    reviews.reviews.length === 0
  ) {
    return {
      ok: false,
      readOnly24,
      candidateProducts: {},
      uncoveredProducts: [],
      issues: blockingIssues,
    };
  }

  const index = buildProductIndex(product.products);
  const audit = auditFeeds({
    products: product.products,
    index,
    reviews: reviews.reviews,
    rowErrors: reviews.rowErrors,
    issues: [...product.issues, ...reviews.issues],
    scope,
  });

  const reasonSet = new Set<string>();
  for (const finding of audit.findings) {
    for (const code of finding.reasonCodes) {
      reasonSet.add(code);
    }
  }
  for (const issue of audit.issues) {
    reasonSet.add(issue.code);
  }
  const availableReasonCodes = [...reasonSet].sort((a, b) => a.localeCompare(b));

  const groupCounts: GroupCounts = {
    all: audit.findings.length,
    direct: audit.summary.byStatus.EXACT_OFFER_ID,
    single_candidate:
      audit.summary.byStatus.EXACT_GTIN_CANDIDATE +
      audit.summary.byStatus.BRAND_MPN_CANDIDATE,
    ambiguous_conflict:
      audit.summary.byStatus.AMBIGUOUS + audit.summary.byStatus.CONFLICT,
    unmatched: audit.summary.byStatus.UNMATCHED,
    input_errors: audit.summary.byStatus.INPUT_ERROR,
  };

  const trimmedLabel = scope.feedLabel?.trim();
  const baseSummary = buildTextSummary(audit, {
    ...(trimmedLabel ? { feedLabel: trimmedLabel } : {}),
  });
  const extraLines: string[] = [];
  if (audit.summary.directOfferIds.length > 0) {
    extraLines.push(
      `Direct Offer IDs (up to 5): ${audit.summary.directOfferIds.slice(0, 5).join(", ")}`
    );
  }
  if (audit.summary.uncoveredOfferIds.length > 0) {
    extraLines.push(
      `Uncovered Offer IDs (up to 5): ${audit.summary.uncoveredOfferIds.slice(0, 5).join(", ")}`
    );
  }
  const textSummary =
    extraLines.length > 0 ? `${baseSummary}\n${extraLines.join("\n")}` : baseSummary;

  const session: AuditSession = {
    audit,
    scope,
    readOnly24: false,
    textSummary,
    availableReasonCodes,
    groupCounts,
  };

  const initialQuery = queryAuditSession(session, { page: 1, pageSize });

  return {
    ok: true,
    readOnly24: false,
    summary: audit.summary,
    page: initialQuery.page,
    candidateProducts: initialQuery.candidateProducts,
    uncoveredProducts: audit.uncoveredProducts,
    issues: audit.issues,
    availableReasonCodes,
    groupCounts,
    textSummary,
    session,
  };
}

export function downloadAuditCsv(session: AuditSession): Blob {
  const csv = buildCsvReport(session.audit);
  return new Blob([csv], { type: "text/csv;charset=utf-8" });
}

export type WorkerRequest =
  | {
      type: "prepare";
      requestId: number;
      slot: FeedSlot;
      mode: SessionMode;
      file: Blob;
    }
  | {
      type: "run";
      requestId: number;
      product: ParseProductResult;
      reviews: ParseReviewResult;
      scope: ScopeConfirmation;
      pageSize?: number;
    }
  | {
      type: "query";
      requestId: number;
      query: AuditQuery;
    }
  | {
      type: "download";
      requestId: number;
    };

export type WorkerResponse =
  | ({
      type: "prepared";
      requestId: number;
    } & PrepareSlotResult)
  | ({
      type: "result";
      requestId: number;
    } & Omit<RunAuditSessionResult, "session">)
  | ({
      type: "queried";
      requestId: number;
    } & QueryAuditSessionResult)
  | {
      type: "downloadReady";
      requestId: number;
      blob: Blob;
    }
  | {
      type: "error";
      requestId: number;
      code: "READ_FAILED";
    };

