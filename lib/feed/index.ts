import { foldSpaces, normalizeUrlForCompare, validateAndNormalizeGtin } from "./normalize";
import type { Product } from "./types";

export interface ProductIndex {
  byOfferId: Map<string, Product[]>;
  byOfferIdFolded: Map<string, Product[]>;
  byOfferIdLower: Map<string, Product[]>;
  byGTIN: Map<string, Product[]>;
  byBrandMpn: Map<string, Map<string, Product[]>>;
  bySku: Map<string, Product[]>;
  byGroup: Map<string, Product[]>;
  byUrl: Map<string, Product[]>;
}

function appendToMap<K, V>(map: Map<K, V[]>, key: K, value: V, dedupeRef = false): void {
  const existing = map.get(key);
  if (existing) {
    if (!dedupeRef || !existing.includes(value)) {
      existing.push(value);
    }
  } else {
    map.set(key, [value]);
  }
}

export function buildProductIndex(products: readonly Product[]): ProductIndex {
  const byOfferId = new Map<string, Product[]>();
  const byOfferIdFolded = new Map<string, Product[]>();
  const byOfferIdLower = new Map<string, Product[]>();
  const byGTIN = new Map<string, Product[]>();
  const byBrandMpn = new Map<string, Map<string, Product[]>>();
  const bySku = new Map<string, Product[]>();
  const byGroup = new Map<string, Product[]>();
  const byUrl = new Map<string, Product[]>();

  for (const product of products) {
    if (product.offerId.length > 0) {
      appendToMap(byOfferId, product.offerId, product);
      const folded = foldSpaces(product.offerId);
      if (folded.length > 0) {
        appendToMap(byOfferIdFolded, folded, product);
        appendToMap(byOfferIdLower, folded.toLowerCase(), product);
      }
    }

    for (const rawGtin of product.gtins) {
      const gtinRes = validateAndNormalizeGtin(rawGtin);
      if (gtinRes.ok) {
        appendToMap(byGTIN, gtinRes.normalized14, product, true);
      }
    }

    if (product.brand && product.mpn) {
      let mpnMap = byBrandMpn.get(product.brand);
      if (!mpnMap) {
        mpnMap = new Map<string, Product[]>();
        byBrandMpn.set(product.brand, mpnMap);
      }
      appendToMap(mpnMap, product.mpn, product);
    }

    if (product.sku) {
      appendToMap(bySku, product.sku, product);
    }

    if (product.itemGroupId) {
      appendToMap(byGroup, product.itemGroupId, product);
    }

    if (product.link) {
      const normUrl = normalizeUrlForCompare(product.link);
      if (normUrl) {
        appendToMap(byUrl, normUrl, product);
      }
    }
  }

  return {
    byOfferId,
    byOfferIdFolded,
    byOfferIdLower,
    byGTIN,
    byBrandMpn,
    bySku,
    byGroup,
    byUrl,
  };
}
