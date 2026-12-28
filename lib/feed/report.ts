import { calculateCoverageRate } from "./match";
import { statuses } from "./types";
import type { AuditResult, Finding } from "./types";

const CSV_HEADERS = [
  "record_type",
  "review_id",
  "product_index",
  "status",
  "severity",
  "reason_codes",
  "source_fields",
  "raw_ids",
  "transforms",
  "candidate_offer_ids",
  "next_step",
] as const;

const FORMULA_TRIGGER_PATTERN = /^[\s\u00A0]*[=+\-@\t\r\n]/;
const LEADING_ZERO_DIGITS_PATTERN = /^0\d+$/;
const LONG_DIGITS_PATTERN = /^\d{12,}$/;
const NEEDS_CSV_QUOTE_PATTERN = /["\r\n,]|^['\s\u00A0]/;

export function protectCsvCell(value: string): string {
  if (
    FORMULA_TRIGGER_PATTERN.test(value) ||
    LEADING_ZERO_DIGITS_PATTERN.test(value) ||
    LONG_DIGITS_PATTERN.test(value)
  ) {
    return `'${value}`;
  }
  return value;
}

function formatCsvCell(value: string): string {
  const safe = protectCsvCell(value);
  if (NEEDS_CSV_QUOTE_PATTERN.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatCsvRow(cells: readonly string[]): string {
  return cells.map((cell) => formatCsvCell(cell)).join(",");
}

function dedupStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

export function getNextStepForFinding(finding: Finding): string {
  switch (finding.status) {
    case "INPUT_ERROR":
      return "Fix source feed structural error before relying on aggregate totals.";
    case "CONFLICT":
      return "Compare conflicting strong identifiers on both feeds side-by-side without auto-fixing.";
    case "AMBIGUOUS":
      if (finding.reasonCodes.includes("SPACE_FOLD_COLLISION")) {
        return "Resolve Offer ID whitespace collisions between catalog items and review references.";
      }
      if (finding.reasonCodes.includes("PARTIAL_OFFER_ID_MISMATCH")) {
        return "Inspect matched and missing Offer IDs in this multi-product reference.";
      }
      if (finding.reasonCodes.includes("WEAK_ONLY")) {
        return "Verify weak SKU/URL match manually and add strong Offer ID or GTIN identifiers.";
      }
      if (
        finding.reasonCodes.includes("SPACE_FOLD_MATCH") ||
        finding.reasonCodes.includes("CASE_MISMATCH_WARNING")
      ) {
        return "Align exact Offer ID spacing and casing between reviews and product feeds.";
      }
      return "Expand candidate products and verify variant-level Offer IDs or GTINs manually.";
    case "EXACT_OFFER_ID":
      return "Direct Offer ID match confirmed.";
    case "EXACT_GTIN_CANDIDATE":
      return "Confirm GTIN candidate and variant alignment; add exact Offer ID to strengthen direct matching.";
    case "BRAND_MPN_CANDIDATE":
      return "Manually verify Brand+MPN candidate and add exact Offer ID or GTIN where available.";
    case "UNMATCHED":
      return "Check snapshot scope alignment and confirm product identifiers exist in the catalog.";
  }
}

function reportId(value: string): string {
  return value.includes("@") && /@[^@\s]+\.[^@\s]+/.test(value) ? "[REDACTED]" : value;
}

export function buildCsvReport(audit: AuditResult): string {
  const lines: string[] = [formatCsvRow(CSV_HEADERS)];

  for (const finding of audit.findings) {
    const sourceFields = dedupStrings(finding.evidence.map((e) => e.sourceField));
    const rawIds = finding.evidence
      .filter((e) => e.sourceField !== "url")
      .map((e) => reportId(e.raw));
    const transforms = dedupStrings(
      finding.evidence.flatMap((e) => (e.transform ? [e.transform] : []))
    );

    lines.push(
      formatCsvRow([
        "relation",
        reportId(finding.reviewId),
        String(finding.productIndex),
        finding.status,
        finding.severity,
        JSON.stringify(finding.reasonCodes),
        JSON.stringify(sourceFields),
        JSON.stringify(rawIds),
        JSON.stringify(transforms),
        JSON.stringify(finding.candidateOfferIds.map(reportId)),
        getNextStepForFinding(finding),
      ])
    );
  }

  for (const entry of audit.uncoveredProducts) {
    const reasonCodes = [
      entry.hasCandidates ? "UNCOVERED_WITH_CANDIDATES" : "UNCOVERED_NO_CANDIDATES",
      ...entry.candidateStatuses,
    ];
    lines.push(
      formatCsvRow([
        "uncovered_product",
        "",
        "",
        "UNMATCHED",
        "info",
        JSON.stringify(reasonCodes),
        JSON.stringify(["offerId"]),
        JSON.stringify([reportId(entry.offerId)]),
        "[]",
        JSON.stringify([reportId(entry.offerId)]),
        "Inspect uncovered product Offer ID and match candidates in product_reviews.",
      ])
    );
  }

  for (const issue of audit.issues) {
    lines.push(
      formatCsvRow([
        "input_error",
        reportId(issue.location?.reviewId ?? ""),
        issue.location?.productIndex !== undefined
          ? String(issue.location.productIndex)
          : "",
        "INPUT_ERROR",
        issue.severity,
        JSON.stringify([issue.code]),
        JSON.stringify(issue.location?.field ? [issue.location.field] : []),
        "[]",
        "[]",
        "[]",
        issue.nextStep,
      ])
    );
  }

  return lines.join("\r\n");
}

export function buildTextSummary(
  audit: AuditResult
): string {
  const { summary, issues, findings } = audit;
  const coverageRate = calculateCoverageRate(summary, issues);

  const lines: string[] = ["Review Feed Inspector — Summary"];
  lines.push(
    `Counts: ${summary.products} products, ${summary.reviews} reviews, ${summary.relations} relations, ${summary.offerReferences} offer references`
  );

  if (coverageRate !== null) {
    const pct = (coverageRate * 100).toFixed(1);
    lines.push(
      `Direct product coverage: ${summary.directOfferIds.length} / ${summary.products} (${pct}%)`
    );
  } else {
    lines.push(
      `Direct product coverage: unavailable (${summary.products === 0 ? "zero products" : "blocking input or scope errors present"})`
    );
  }

  lines.push(
    `Uncovered products: ${summary.uncoveredOfferIds.length}`
  );

  const statusParts = statuses
    .filter((s) => summary.byStatus[s] > 0)
    .map((s) => `${s}: ${summary.byStatus[s]}`);
  if (statusParts.length > 0) {
    lines.push(`Status breakdown: ${statusParts.join(", ")}`);
  }

  const reasonCounts = new Map<string, number>();
  for (const f of findings) {
    for (const code of f.reasonCodes) {
      reasonCounts.set(code, (reasonCounts.get(code) ?? 0) + 1);
    }
  }
  for (const issue of issues) {
    reasonCounts.set(issue.code, (reasonCounts.get(issue.code) ?? 0) + 1);
  }
  if (reasonCounts.size > 0) {
    const reasonParts = [...reasonCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([code, count]) => `${code}: ${count}`);
    lines.push(`Reasons: ${reasonParts.join(", ")}`);
  }

  const nextSteps: string[] = [];
  if (issues.some((i) => i.severity === "error")) {
    nextSteps.push("Resolve blocking input/scope errors before relying on coverage totals.");
  }
  if (summary.byStatus.CONFLICT > 0) {
    nextSteps.push("Inspect CONFLICT relations side-by-side to reconcile mismatched identifiers.");
  }
  if (summary.byStatus.AMBIGUOUS > 0) {
    nextSteps.push("Review AMBIGUOUS relations and expand candidate products to confirm variants.");
  }
  if (summary.byStatus.EXACT_GTIN_CANDIDATE > 0 || summary.byStatus.BRAND_MPN_CANDIDATE > 0) {
    nextSteps.push("Confirm GTIN and Brand+MPN candidates and add exact Offer IDs where possible.");
  }
  if (summary.uncoveredOfferIds.length > 0) {
    nextSteps.push("Check uncovered products for missing Offer IDs or unmatched identifiers.");
  }
  if (nextSteps.length > 0) {
    lines.push(`Next steps: ${nextSteps.join(" ")}`);
  }

  lines.push(
    "Note: Exported CSV applies leading apostrophe (') text protection on formula-prefixed, leading-zero, and long numeric scalar cells."
  );

  return lines.join("\n");
}
