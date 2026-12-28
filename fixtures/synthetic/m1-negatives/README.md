# M1 Synthetic Negative Fixtures

All files in this directory are synthetic test inputs used by `tests/unit/parse-product.test.ts` and `tests/unit/parse-review.test.ts`:

- `products-iso-encoding.xml`: RSS 2.0 XML with conflicting `encoding="ISO-8859-1"` declaration (`ENCODING`).
- `products-duplicate-col.csv`: Product CSV with duplicate target header `brand` (`DUPLICATE_COLUMN`).
- `reviews-2.4.xml`: Google Product Reviews 2.4 XML (`LEGACY_2_4_READ_ONLY` read-only warning).
- `reviews-wrong-hierarchy.xml`: Reviews 2.5 XML with `<offer_id>` placed directly under `<product>` instead of `<product_ids>/<offer_ids>` (`INVALID_XML` / `MISSING_REQUIRED_FIELD`).
