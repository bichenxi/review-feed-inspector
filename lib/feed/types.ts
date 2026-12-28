// No reviewer profile, review text, ratings, file names or account metadata here.
export const statuses = [
  "EXACT_OFFER_ID",
  "EXACT_GTIN_CANDIDATE",
  "BRAND_MPN_CANDIDATE",
  "AMBIGUOUS",
  "CONFLICT",
  "UNMATCHED",
  "INPUT_ERROR",
] as const;

export type Status = (typeof statuses)[number];

export type FeedSlot = "product" | "reviews";
export type ProductFormat = "rss_xml" | "csv" | "tsv";
export type ReviewFormat = "reviews_xml_2_5" | "reviews_xml_2_4";

export interface ErrorLocation {
  line?: number;
  column?: number;
  row?: number;
  field?: string;
  reviewId?: string;
  productIndex?: number;
}

export type FeedErrorCode =
  | "EMPTY"
  | "TOO_LARGE"
  | "ENCODING"
  | "UNSAFE_XML"
  | "READ_FAILED"
  | "INVALID_XML"
  | "INVALID_CSV"
  | "WRONG_FILE_SLOT"
  | "UNSUPPORTED_FORMAT"
  | "UNSUPPORTED_VERSION"
  | "LEGACY_2_4_READ_ONLY"
  | "MISSING_REQUIRED_FIELD"
  | "DUPLICATE_COLUMN"
  | "ROW_COLUMN_MISMATCH"
  | "DUPLICATE_PRODUCT_ID"
  | "DUPLICATE_REVIEW_ID"
  | "CANDIDATE_LIMIT_EXCEEDED"
  | "PRODUCT_LIMIT_EXCEEDED"
  | "RELATION_LIMIT_EXCEEDED"
  | "NESTING_LIMIT_EXCEEDED"
  | "NODE_SIZE_LIMIT_EXCEEDED"
  | "ZERO_RECORDS"
  | "SCOPE_NOT_CONFIRMED"
  | "SCOPE_MISMATCH";

export interface FeedIssue {
  code: FeedErrorCode;
  message: string;
  severity: "error" | "warning";
  location?: ErrorLocation;
  nextStep: string;
}

export interface ScopeConfirmation {
  sameMerchant: boolean;
  sameMarket: boolean;
  sameLanguage: boolean;
  feedLabel?: string;
  mixedScopeReported?: boolean;
}

export interface Product {
  offerId: string;
  gtins: readonly string[];
  brand?: string;
  mpn?: string;
  sku?: string;
  itemGroupId?: string;
  link?: string;
}

export interface Review {
  reviewId: string;
  relations: readonly ReviewProductRelation[];
}

export interface RelationKey {
  reviewId: string;
  productIndex: number; // zero-based source order within this review
}

export interface ReviewProductRelation extends RelationKey {
  offerIds: readonly string[];
  gtins: readonly string[];
  brands: readonly string[];
  mpns: readonly string[];
  skus: readonly string[];
  itemGroupIds: readonly string[];
  productUrl?: string;
}

export type RelationSnapshot = Omit<ReviewProductRelation, "reviewId" | "productIndex">;

export interface Evidence {
  sourceField: "offerId" | "gtin" | "brand" | "mpn" | "sku" | "itemGroupId" | "url";
  raw: string;
  transform?: "space-fold" | "gtin-14" | "case-warning";
  comparedValue?: string;
  candidateOfferIds: readonly string[];
}

export interface Finding extends RelationKey {
  status: Status;
  severity: "info" | "warning" | "error";
  reasonCodes: readonly string[];
  candidateOfferIds: readonly string[];
  evidence: readonly Evidence[];
  relationSnapshot?: RelationSnapshot;
}

export interface AuditSummary {
  products: number;
  reviews: number;
  relations: number;
  offerReferences: number;
  byStatus: Record<Status, number>;
  directOfferIds: readonly string[];
  uncoveredOfferIds: readonly string[];
}

export interface UncoveredProductEntry {
  offerId: string;
  hasCandidates: boolean;
  candidateStatuses: readonly Status[];
}

export interface AuditResult {
  summary: AuditSummary;
  findings: readonly Finding[];
  candidateProducts: Record<string, Product>;
  uncoveredProducts: readonly UncoveredProductEntry[];
  issues: readonly FeedIssue[];
}

export interface ParseProductResult {
  format: ProductFormat | null;
  products: Product[];
  previewOfferIds: readonly string[];
  missingFieldCounts: { id: number };
  duplicateIdCount: number;
  issues: FeedIssue[];
}

export interface ParseReviewResult {
  format: ReviewFormat | null;
  readOnlyWarning: boolean;
  reviews: Review[];
  rowErrors: FeedIssue[];
  issues: FeedIssue[];
}
