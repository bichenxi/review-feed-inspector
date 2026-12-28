import type { ProductIndex } from "./index";
import { normalizeUrlForCompare, scrubSensitiveUrl, validateAndNormalizeGtin, foldSpaces } from "./normalize";
import { statuses } from "./types";
import type {
  AuditResult,
  AuditSummary,
  Evidence,
  FeedIssue,
  Finding,
  Product,
  RelationSnapshot,
  Review,
  ReviewProductRelation,
  ScopeConfirmation,
  Status,
  UncoveredProductEntry,
} from "./types";

export interface AuditFeedsInput {
  products: readonly Product[];
  index: ProductIndex;
  reviews: readonly Review[];
  rowErrors: readonly FeedIssue[];
  issues: readonly FeedIssue[];
  scope: ScopeConfirmation;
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

function dedupProductOfferIds(products: readonly Product[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of products) {
    if (!seen.has(p.offerId)) {
      seen.add(p.offerId);
      out.push(p.offerId);
    }
  }
  return out;
}

function appendProductUnique(map: Map<string, Product[]>, key: string, product: Product): void {
  const list = map.get(key);
  if (!list) {
    map.set(key, [product]);
    return;
  }
  if (!list.includes(product)) {
    list.push(product);
  }
}

function buildParentUrlIndex(products: readonly Product[]): Map<string, Product[]> {
  const byParentUrl = new Map<string, Product[]>();
  for (const product of products) {
    if (!product.link) continue;
    const norm = normalizeUrlForCompare(product.link);
    if (!norm) continue;
    let parsed: URL;
    try {
      parsed = new URL(norm);
    } catch {
      continue;
    }

    const basePath =
      parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname;

    if ((parsed.search !== "" || parsed.hash !== "") && basePath !== "/") {
      appendProductUnique(byParentUrl, `${parsed.origin}${basePath}`, product);
    }

    const segments = basePath.split("/").filter((s) => s.length > 0);
    if (segments.length > 64) throw new CandidateLimitError();
    for (let len = 1; len < segments.length; len++) {
      const ancestor = `/${segments.slice(0, len).join("/")}`;
      appendProductUnique(byParentUrl, `${parsed.origin}${ancestor}`, product);
    }
  }
  return byParentUrl;
}

function lookupParentUrl(
  byParentUrl: Map<string, Product[]>,
  normalizedUrl: string
): Product[] {
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return [];
  }
  if (parsed.search !== "" || parsed.hash !== "" || parsed.pathname === "/") {
    return [];
  }
  const pathKey =
    parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
      ? parsed.pathname.slice(0, -1)
      : parsed.pathname;
  return byParentUrl.get(`${parsed.origin}${pathKey}`) ?? [];
}

function buildRelationSnapshot(rel: ReviewProductRelation): RelationSnapshot {
  return {
    offerIds: [...rel.offerIds],
    gtins: [...rel.gtins],
    brands: [...rel.brands],
    mpns: [...rel.mpns],
    skus: [...rel.skus],
    itemGroupIds: [...rel.itemGroupIds],
    ...(rel.productUrl !== undefined
      ? { productUrl: scrubSensitiveUrl(rel.productUrl) }
      : {}),
  };
}

function sanitizeCandidateProduct(product: Product): Product {
  return {
    offerId: product.offerId,
    gtins: [...product.gtins],
    ...(product.brand !== undefined ? { brand: product.brand } : {}),
    ...(product.mpn !== undefined ? { mpn: product.mpn } : {}),
    ...(product.sku !== undefined ? { sku: product.sku } : {}),
    ...(product.itemGroupId !== undefined ? { itemGroupId: product.itemGroupId } : {}),
    ...(product.link !== undefined ? { link: scrubSensitiveUrl(product.link) } : {}),
  };
}

export class CandidateLimitError extends Error {
  constructor() { super("CANDIDATE_LIMIT_EXCEEDED"); }
}

function evaluateRelation(
  rel: ReviewProductRelation,
  index: ProductIndex,
  byParentUrl: Map<string, Product[]>,
  budget: { remaining: number }
): Finding {
  const reasonCodes: string[] = [];
  const evidence: Evidence[] = [];

  function record(item: Evidence) {
    budget.remaining -= item.candidateOfferIds.length;
    if (budget.remaining < 0) throw new CandidateLimitError();
    evidence.push(item);
  }

  // 1. Evaluate Offer IDs
  const exactMatchedOfferIds: string[] = [];
  let exactHitCount = 0;
  const missedOfferIds: string[] = [];
  const duplicateExactOfferProducts: Product[] = [];
  const spaceFoldCollisions: Product[] = [];
  const spaceFoldCandidates: Product[] = [];
  const caseMismatchCandidates: Product[] = [];

  for (const rawId of rel.offerIds) {
    const exactHits = index.byOfferId.get(rawId) ?? [];
    if (exactHits.length === 1) {
      const folded = foldSpaces(rawId);
      const siblings = index.byOfferIdFolded.get(folded) ?? [];
      if (siblings.length > 1) {
        spaceFoldCollisions.push(...siblings);
        reasonCodes.push("SPACE_FOLD_COLLISION");
        record({ sourceField: "offerId", raw: rawId, transform: "space-fold",
          comparedValue: folded, candidateOfferIds: dedupProductOfferIds(siblings) });
      }
      exactHitCount += 1;
      const hit = exactHits[0]!;
      exactMatchedOfferIds.push(hit.offerId);
      record({
        sourceField: "offerId",
        raw: rawId,
        candidateOfferIds: [hit.offerId],
      });
    } else if (exactHits.length > 1) {
      duplicateExactOfferProducts.push(...exactHits);
      reasonCodes.push("DUPLICATE_PRODUCT_ID");
      record({
        sourceField: "offerId",
        raw: rawId,
        candidateOfferIds: dedupProductOfferIds(exactHits),
      });
    } else {
      missedOfferIds.push(rawId);
      const folded = foldSpaces(rawId);
      const foldedHits = folded.length > 0 ? index.byOfferIdFolded.get(folded) ?? [] : [];
      if (foldedHits.length > 1) {
        spaceFoldCollisions.push(...foldedHits);
        reasonCodes.push("SPACE_FOLD_COLLISION");
        record({
          sourceField: "offerId",
          raw: rawId,
          transform: "space-fold",
          comparedValue: folded,
          candidateOfferIds: dedupProductOfferIds(foldedHits),
        });
      } else if (foldedHits.length === 1) {
        const hit = foldedHits[0]!;
        spaceFoldCandidates.push(hit);
        reasonCodes.push("SPACE_FOLD_MATCH");
        record({
          sourceField: "offerId",
          raw: rawId,
          transform: "space-fold",
          comparedValue: folded,
          candidateOfferIds: [hit.offerId],
        });
      } else {
        const lower = folded.toLowerCase();
        const lowerHits = lower.length > 0 ? index.byOfferIdLower.get(lower) ?? [] : [];
        if (lowerHits.length >= 1) {
          caseMismatchCandidates.push(...lowerHits);
          reasonCodes.push("CASE_MISMATCH_WARNING");
          record({
            sourceField: "offerId",
            raw: rawId,
            transform: "case-warning",
            comparedValue: lower,
            candidateOfferIds: dedupProductOfferIds(lowerHits),
          });
        } else {
          record({
            sourceField: "offerId",
            raw: rawId,
            candidateOfferIds: [],
          });
        }
      }
    }
  }

  const hasPartialOfferMismatch =
    exactHitCount > 0 && missedOfferIds.length > 0;
  if (hasPartialOfferMismatch) {
    reasonCodes.push("PARTIAL_OFFER_ID_MISMATCH");
  } else if (rel.offerIds.length > 0 && exactHitCount === 0 && duplicateExactOfferProducts.length === 0) {
    reasonCodes.push("OFFER_ID_NOT_FOUND");
  }

  // 2. Evaluate GTINs
  const uniqueGtinTargetSet = new Set<string>();
  const uniqueGtinTargetsOrdered: string[] = [];
  const duplicateGtinProducts: Product[] = [];
  let hasDuplicateGtin = false;

  for (const rawGtin of rel.gtins) {
    const gtinRes = validateAndNormalizeGtin(rawGtin);
    if (!gtinRes.ok) {
      reasonCodes.push(gtinRes.reason);
      record({
        sourceField: "gtin",
        raw: rawGtin,
        candidateOfferIds: [],
      });
    } else {
      const hits = index.byGTIN.get(gtinRes.normalized14) ?? [];
      const candIds = dedupProductOfferIds(hits);
      record({
        sourceField: "gtin",
        raw: rawGtin,
        transform: "gtin-14",
        comparedValue: gtinRes.normalized14,
        candidateOfferIds: candIds,
      });
      if (hits.length === 1) {
        const hitId = hits[0]!.offerId;
        if (!uniqueGtinTargetSet.has(hitId)) {
          uniqueGtinTargetSet.add(hitId);
          uniqueGtinTargetsOrdered.push(hitId);
        }
      } else if (hits.length > 1) {
        hasDuplicateGtin = true;
        reasonCodes.push("DUPLICATE_GTIN");
        duplicateGtinProducts.push(...hits);
      } else {
        reasonCodes.push("GTIN_NOT_FOUND");
      }
    }
  }

  // 3. Evaluate Brand + MPN
  let uniqueBrandMpnTarget: Product | null = null;
  const duplicateBrandMpnProducts: Product[] = [];
  let hasDuplicateBrandMpn = false;

  if (rel.brands.length === 1 && rel.mpns.length === 1) {
    const brand = rel.brands[0]!;
    const mpn = rel.mpns[0]!;
    const hits = index.byBrandMpn.get(brand)?.get(mpn) ?? [];
    const candIds = dedupProductOfferIds(hits);
    record({
      sourceField: "brand",
      raw: brand,
      candidateOfferIds: candIds,
    });
    record({
      sourceField: "mpn",
      raw: mpn,
      candidateOfferIds: candIds,
    });
    if (hits.length === 1) {
      uniqueBrandMpnTarget = hits[0]!;
    } else if (hits.length > 1) {
      hasDuplicateBrandMpn = true;
      reasonCodes.push("DUPLICATE_BRAND_MPN");
      duplicateBrandMpnProducts.push(...hits);
    } else {
      reasonCodes.push("BRAND_MPN_NOT_FOUND");
    }
  } else if (
    (rel.brands.length > 0 && rel.mpns.length === 0) ||
    (rel.brands.length === 0 && rel.mpns.length > 0)
  ) {
    reasonCodes.push("INCOMPLETE_BRAND_MPN");
    for (const b of rel.brands) {
      record({ sourceField: "brand", raw: b, candidateOfferIds: [] });
    }
    for (const m of rel.mpns) {
      record({ sourceField: "mpn", raw: m, candidateOfferIds: [] });
    }
  } else if (rel.brands.length > 1 || rel.mpns.length > 1) {
    reasonCodes.push("UNPAIRED_BRAND_MPN");
    for (const b of rel.brands) {
      record({ sourceField: "brand", raw: b, candidateOfferIds: [] });
    }
    for (const m of rel.mpns) {
      record({ sourceField: "mpn", raw: m, candidateOfferIds: [] });
    }
  }

  // 4. Evaluate Weak & Auxiliary Signals (SKU, URL, item_group_id)
  const skuMatches: Product[] = [];
  for (const rawSku of rel.skus) {
    const hits = index.bySku.get(rawSku) ?? [];
    const candIds = dedupProductOfferIds(hits);
    record({
      sourceField: "sku",
      raw: rawSku,
      candidateOfferIds: candIds,
    });
    skuMatches.push(...hits);
  }

  const exactUrlMatches: Product[] = [];
  const parentUrlMatches: Product[] = [];
  if (rel.productUrl !== undefined) {
    const scrubbedUrl = scrubSensitiveUrl(rel.productUrl);
    const normUrl = normalizeUrlForCompare(rel.productUrl);
    if (normUrl) {
      const scrubbedNormUrl = scrubSensitiveUrl(normUrl);
      const exactHits = index.byUrl.get(normUrl) ?? [];
      if (exactHits.length > 0) {
        exactUrlMatches.push(...exactHits);
        record({
          sourceField: "url",
          raw: scrubbedUrl,
          comparedValue: scrubbedNormUrl,
          candidateOfferIds: dedupProductOfferIds(exactHits),
        });
      } else {
        const parentHits = lookupParentUrl(byParentUrl, normUrl);
        if (parentHits.length > 0) {
          parentUrlMatches.push(...parentHits);
          reasonCodes.push("PARENT_URL_MATCH");
          record({
            sourceField: "url",
            raw: scrubbedUrl,
            comparedValue: scrubbedNormUrl,
            candidateOfferIds: dedupProductOfferIds(parentHits),
          });
        } else {
          record({
            sourceField: "url",
            raw: scrubbedUrl,
            comparedValue: scrubbedNormUrl,
            candidateOfferIds: [],
          });
        }
      }
    } else {
      record({
        sourceField: "url",
        raw: scrubbedUrl,
        candidateOfferIds: [],
      });
    }
  }

  const groupMatches: Product[] = [];
  for (const rawGroup of rel.itemGroupIds) {
    const hits = index.byGroup.get(rawGroup) ?? [];
    const candIds = dedupProductOfferIds(hits);
    record({
      sourceField: "itemGroupId",
      raw: rawGroup,
      candidateOfferIds: candIds,
    });
    groupMatches.push(...hits);
  }

  // 5. Conflict detection across strong-tier evidence
  const exactOfferTargetSet = new Set(exactMatchedOfferIds);
  let hasStrongConflict = false;

  if (exactOfferTargetSet.size === 0 && uniqueGtinTargetSet.size > 1) {
    hasStrongConflict = true;
  }

  if (exactOfferTargetSet.size > 0) {
    for (const g of uniqueGtinTargetsOrdered) {
      if (!exactOfferTargetSet.has(g)) {
        hasStrongConflict = true;
      }
    }
    if (uniqueBrandMpnTarget && !exactOfferTargetSet.has(uniqueBrandMpnTarget.offerId)) {
      hasStrongConflict = true;
    }
  } else if (uniqueGtinTargetsOrdered.length === 1 && uniqueBrandMpnTarget) {
    if (uniqueGtinTargetsOrdered[0] !== uniqueBrandMpnTarget.offerId) {
      hasStrongConflict = true;
    }
  }

  const relationSnapshot = buildRelationSnapshot(rel);

  // Rank 2: CONFLICT
  if (hasStrongConflict) {
    reasonCodes.push("STRONG_ID_CONFLICT");
    const candidateOfferIds = dedupStrings([
      ...exactMatchedOfferIds,
      ...uniqueGtinTargetsOrdered,
      ...(uniqueBrandMpnTarget ? [uniqueBrandMpnTarget.offerId] : []),
    ]);
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "CONFLICT",
      severity: "error",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds,
      evidence,
      relationSnapshot,
    };
  }

  // Rank 3: Structural / Strong-Tier AMBIGUOUS
  if (
    hasPartialOfferMismatch ||
    duplicateExactOfferProducts.length > 0 ||
    spaceFoldCollisions.length > 0 ||
    hasDuplicateGtin ||
    hasDuplicateBrandMpn
  ) {
    const candidateOfferIds = dedupStrings([
      ...exactMatchedOfferIds,
      ...dedupProductOfferIds(duplicateExactOfferProducts),
      ...dedupProductOfferIds(spaceFoldCollisions),
      ...dedupProductOfferIds(duplicateGtinProducts),
      ...dedupProductOfferIds(duplicateBrandMpnProducts),
      ...(hasPartialOfferMismatch
        ? []
        : [
            ...uniqueGtinTargetsOrdered,
            ...(uniqueBrandMpnTarget ? [uniqueBrandMpnTarget.offerId] : []),
          ]),
    ]);
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "AMBIGUOUS",
      severity: "warning",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds,
      evidence,
      relationSnapshot,
    };
  }

  // Rank 4: EXACT_OFFER_ID
  if (
    rel.offerIds.length > 0 &&
    exactHitCount === rel.offerIds.length &&
    duplicateExactOfferProducts.length === 0
  ) {
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "EXACT_OFFER_ID",
      severity: "info",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds: dedupStrings(exactMatchedOfferIds),
      evidence,
      relationSnapshot,
    };
  }

  // Rank 5: EXACT_GTIN_CANDIDATE
  if (uniqueGtinTargetsOrdered.length === 1) {
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "EXACT_GTIN_CANDIDATE",
      severity: "info",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds: [...uniqueGtinTargetsOrdered],
      evidence,
      relationSnapshot,
    };
  }

  // Rank 6: BRAND_MPN_CANDIDATE
  if (uniqueBrandMpnTarget !== null) {
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "BRAND_MPN_CANDIDATE",
      severity: "info",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds: [uniqueBrandMpnTarget.offerId],
      evidence,
      relationSnapshot,
    };
  }

  // Rank 7a: Non-colliding SPACE_FOLD_MATCH or CASE_MISMATCH_WARNING
  if (spaceFoldCandidates.length > 0 || caseMismatchCandidates.length > 0) {
    const candidateOfferIds = dedupStrings([
      ...dedupProductOfferIds(spaceFoldCandidates),
      ...dedupProductOfferIds(caseMismatchCandidates),
    ]);
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "AMBIGUOUS",
      severity: "warning",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds,
      evidence,
      relationSnapshot,
    };
  }

  // Rank 7 (parent/group): item_group_id-only or parent-URL-only
  if (groupMatches.length > 0 || parentUrlMatches.length > 0) {
    if (groupMatches.length > 0) {
      reasonCodes.push("ITEM_GROUP_ONLY");
    }
    const candidateOfferIds = dedupStrings([
      ...dedupProductOfferIds(groupMatches),
      ...dedupProductOfferIds(parentUrlMatches),
      ...dedupProductOfferIds(skuMatches),
      ...dedupProductOfferIds(exactUrlMatches),
    ]);
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "AMBIGUOUS",
      severity: "warning",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds,
      evidence,
      relationSnapshot,
    };
  }

  // Rank 7b: WEAK_ONLY (explicit SKU or exact preserved URL)
  if (skuMatches.length > 0 || exactUrlMatches.length > 0) {
    reasonCodes.push("WEAK_ONLY");
    const candidateOfferIds = dedupStrings([
      ...dedupProductOfferIds(skuMatches),
      ...dedupProductOfferIds(exactUrlMatches),
    ]);
    return {
      reviewId: rel.reviewId,
      productIndex: rel.productIndex,
      status: "AMBIGUOUS",
      severity: "warning",
      reasonCodes: dedupStrings(reasonCodes),
      candidateOfferIds,
      evidence,
      relationSnapshot,
    };
  }

  // Rank 8: UNMATCHED
  if (reasonCodes.length === 0) {
    reasonCodes.push("STRONG_IDS_NOT_PRESENT");
  }
  return {
    reviewId: rel.reviewId,
    productIndex: rel.productIndex,
    status: "UNMATCHED",
    severity: "warning",
    reasonCodes: dedupStrings(reasonCodes),
    candidateOfferIds: [],
    evidence,
    relationSnapshot,
  };
}

export function auditFeeds(input: AuditFeedsInput): AuditResult {
  const { products, index, reviews, rowErrors, issues, scope } = input;

  const allIssues: FeedIssue[] = [...issues];

  if (scope.mixedScopeReported) {
    allIssues.push({
      code: "SCOPE_MISMATCH",
      message: "Mixed market, language, or feed label snapshots cannot be compared in a single audit.",
      severity: "error",
      nextStep: "Split both snapshots by merchant, market, language, and feed label before running a comparison.",
    });
  }

  if (!scope.sameMerchant || !scope.sameMarket || !scope.sameLanguage) {
    allIssues.push({
      code: "SCOPE_NOT_CONFIRMED",
      message: "Comparison scope is not confirmed for matching merchant, market, and language.",
      severity: "error",
      nextStep: "Verify and confirm that both snapshots share the same merchant, market, and language.",
    });
  }

  // Group locatable rowErrors by (reviewId, productIndex)
  const rowErrorMap = new Map<string, Map<number, FeedIssue[]>>();
  for (const err of rowErrors) {
    const revId = err.location?.reviewId;
    const prodIdx = err.location?.productIndex;
    if (revId !== undefined && revId.length > 0 && prodIdx !== undefined) {
      let byIdx = rowErrorMap.get(revId);
      if (!byIdx) {
        byIdx = new Map<number, FeedIssue[]>();
        rowErrorMap.set(revId, byIdx);
      }
      const list = byIdx.get(prodIdx);
      if (list) {
        list.push(err);
      } else {
        byIdx.set(prodIdx, [err]);
      }
    } else {
      allIssues.push(err);
    }
  }

  const byParentUrl = buildParentUrlIndex(products);
  const findings: Finding[] = [];
  const budget = { remaining: 250_000 };
  let offerReferences = 0;

  for (const review of reviews) {
    for (const rel of review.relations) {
      offerReferences += rel.offerIds.length;
      const byIdx = rowErrorMap.get(rel.reviewId);
      const matchedRowErrs = byIdx?.get(rel.productIndex);
      if (matchedRowErrs && matchedRowErrs.length > 0) {
        byIdx!.delete(rel.productIndex);
        findings.push({
          reviewId: rel.reviewId,
          productIndex: rel.productIndex,
          status: "INPUT_ERROR",
          severity: "error",
          reasonCodes: dedupStrings(matchedRowErrs.map((e) => e.code)),
          candidateOfferIds: [],
          evidence: [],
          relationSnapshot: buildRelationSnapshot(rel),
        });
      } else {
        findings.push(evaluateRelation(rel, index, byParentUrl, budget));
      }
    }
  }

  // Emit findings for any remaining locatable rowErrors not paired with a relation in reviews
  for (const [revId, byIdx] of rowErrorMap.entries()) {
    for (const [prodIdx, errs] of byIdx.entries()) {
      findings.push({
        reviewId: revId,
        productIndex: prodIdx,
        status: "INPUT_ERROR",
        severity: "error",
        reasonCodes: dedupStrings(errs.map((e) => e.code)),
        candidateOfferIds: [],
        evidence: [],
      });
    }
  }

  const byStatus: Record<Status, number> = {
    EXACT_OFFER_ID: 0,
    EXACT_GTIN_CANDIDATE: 0,
    BRAND_MPN_CANDIDATE: 0,
    AMBIGUOUS: 0,
    CONFLICT: 0,
    UNMATCHED: 0,
    INPUT_ERROR: 0,
  };
  for (const s of statuses) {
    byStatus[s] = 0;
  }

  const directOfferIdSet = new Set<string>();
  const directOfferIds: string[] = [];
  const candidateStatusesByOfferId = new Map<string, Status[]>();
  const candidateProducts: Record<string, Product> = Object.create(null);

  for (const finding of findings) {
    byStatus[finding.status] += 1;

    if (finding.status === "EXACT_OFFER_ID") {
      for (const offerId of finding.candidateOfferIds) {
        if (!directOfferIdSet.has(offerId)) {
          directOfferIdSet.add(offerId);
          directOfferIds.push(offerId);
        }
      }
    }

    for (const offerId of finding.candidateOfferIds) {
      let list = candidateStatusesByOfferId.get(offerId);
      if (!list) {
        list = [];
        candidateStatusesByOfferId.set(offerId, list);
      }
      if (!list.includes(finding.status)) {
        list.push(finding.status);
      }

      if (candidateProducts[offerId] === undefined) {
        const prod = index.byOfferId.get(offerId)?.[0];
        if (prod) {
          candidateProducts[offerId] = sanitizeCandidateProduct(prod);
        }
      }
    }
  }

  const seenCatalogIds = new Set<string>();
  const uncoveredOfferIds: string[] = [];
  const uncoveredProducts: UncoveredProductEntry[] = [];

  for (const product of products) {
    if (seenCatalogIds.has(product.offerId)) continue;
    seenCatalogIds.add(product.offerId);
    if (!directOfferIdSet.has(product.offerId)) {
      uncoveredOfferIds.push(product.offerId);
      const candStatuses = candidateStatusesByOfferId.get(product.offerId) ?? [];
      uncoveredProducts.push({
        offerId: product.offerId,
        hasCandidates: candStatuses.length > 0,
        candidateStatuses: candStatuses,
      });
    }
  }

  const summary: AuditSummary = {
    products: products.length,
    reviews: reviews.length,
    relations: findings.length,
    offerReferences,
    byStatus,
    directOfferIds,
    uncoveredOfferIds,
  };

  return {
    summary,
    findings,
    candidateProducts,
    uncoveredProducts,
    issues: allIssues,
  };
}

export function calculateCoverageRate(
  summary: AuditSummary,
  issues: readonly FeedIssue[]
): number | null {
  if (summary.products === 0) {
    return null;
  }
  if (summary.byStatus.INPUT_ERROR > 0) {
    return null;
  }
  if (
    issues.some(
      (issue) =>
        issue.severity === "error" || issue.code === "LEGACY_2_4_READ_ONLY"
    )
  ) {
    return null;
  }
  return summary.directOfferIds.length / summary.products;
}
