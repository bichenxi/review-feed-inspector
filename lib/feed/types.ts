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
