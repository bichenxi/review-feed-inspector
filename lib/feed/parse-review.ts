import { SaxesParser } from "saxes";
import { scrubSensitiveUrl } from "./normalize";
import { limits } from "./preflight";
import type {
  ErrorLocation,
  FeedErrorCode,
  FeedIssue,
  ParseReviewResult,
  Review,
  ReviewFormat,
  ReviewProductRelation,
} from "./types";

const MAX_XML_DEPTH = 32;
const MAX_NODE_CHARS = 100_000;

const PRODUCT_ID_CONTAINERS: Record<string, string> = {
  asins: "asin", // Valid metadata, never a matching key.
  offer_ids: "offer_id",
  gtins: "gtin",
  brands: "brand",
  mpns: "mpn",
  skus: "sku",
  item_group_ids: "item_group_id",
};

const FEED_ALLOWED_CHILDREN = new Set(["version", "reviews", "publisher", "aggregator"]);
const PRODUCT_ALLOWED_CHILDREN = new Set(["product_ids", "product_url", "product_name"]);

class AbortXmlParseError extends Error {
  readonly issue: FeedIssue;
  constructor(issue: FeedIssue) {
    super(issue.code);
    this.issue = issue;
  }
}

function makeIssue(
  code: FeedErrorCode,
  message: string,
  nextStep: string,
  location?: ErrorLocation,
  severity: "error" | "warning" = "error"
): FeedIssue {
  return {
    code,
    message,
    severity,
    ...(location ? { location } : {}),
    nextStep,
  };
}

interface XmlStackFrame {
  local: string;
  charCount: number;
  captureText: boolean;
  text: string;
  line: number;
  column: number;
}

interface PendingProductRelation {
  productIndex: number;
  offerIds: string[];
  gtins: string[];
  brands: string[];
  mpns: string[];
  skus: string[];
  itemGroupIds: string[];
  productUrl?: string;
}

interface PendingReview {
  line: number;
  column: number;
  reviewId?: string;
  reviewIdLine?: number;
  reviewIdCol?: number;
  sawProducts: boolean;
  nextProductIndex: number;
  relations: PendingProductRelation[];
  rowErrors: FeedIssue[];
}

export function parseReviewFeed(text: string): ParseReviewResult {
  const cleanText = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const trimmedStart = cleanText.trimStart();

  const reviews: Review[] = [];
  const rowErrors: FeedIssue[] = [];
  const issues: FeedIssue[] = [];
  let format: ReviewFormat | null = null;
  let readOnlyWarning = false;

  if (!trimmedStart) {
    issues.push(
      makeIssue(
        "EMPTY",
        "Reviews feed is empty.",
        "Choose a non-empty Google Product Reviews XML (2.5) file."
      )
    );
    return { format, readOnlyWarning, reviews, rowErrors, issues };
  }

  if (!trimmedStart.startsWith("<")) {
    issues.push(
      makeIssue(
        "UNSUPPORTED_FORMAT",
        "Product reviews slot requires Google Product Reviews XML, not CSV/TSV.",
        "Upload a Product Reviews XML 2.5 file in the reviews slot."
      )
    );
    return { format, readOnlyWarning, reviews, rowErrors, issues };
  }

  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(cleanText)) {
    issues.push(
      makeIssue(
        "UNSAFE_XML",
        "DTD and entity declarations are unsupported in Product Reviews XML.",
        "Remove DOCTYPE and ENTITY declarations and export plain UTF-8 XML."
      )
    );
    return { format, readOnlyWarning, reviews, rowErrors, issues };
  }

  const parser = new SaxesParser({
    xmlns: true,
    position: true,
    fragment: false,
  });

  const stack: XmlStackFrame[] = [];
  const seenReviewIds = new Set<string>();
  let sawVersion = false;
  let sawReviewsContainer = false;
  let totalRelations = 0;
  let currentReview: PendingReview | null = null;
  let currentProduct: PendingProductRelation | null = null;
  let abortedIssue: FeedIssue | null = null;

  const abortWith = (issue: FeedIssue): never => {
    abortedIssue = issue;
    throw new AbortXmlParseError(issue);
  };

  parser.on("xmldecl", (decl) => {
    if (decl.encoding && decl.encoding.trim().toUpperCase() !== "UTF-8") {
      abortWith(
        makeIssue(
          "ENCODING",
          "XML declaration specifies a non-UTF-8 encoding.",
          "Re-export the reviews feed encoded as UTF-8 and update the XML encoding declaration to UTF-8.",
          { line: parser.line, column: Math.max(1, parser.column), field: "encoding" }
        )
      );
    }
  });

  parser.on("doctype", () => {
    abortWith(
      makeIssue(
        "UNSAFE_XML",
        "DTD declarations are unsupported in Product Reviews XML.",
        "Remove the DOCTYPE declaration and re-export plain UTF-8 XML.",
        { line: parser.line, column: Math.max(1, parser.column) }
      )
    );
  });

  parser.on("error", () => {
    if (abortedIssue) {
      throw new AbortXmlParseError(abortedIssue);
    }
    abortWith(
      makeIssue(
        "INVALID_XML",
        "Product Reviews XML is malformed or truncated.",
        "Check for unclosed tags, mismatched closing tags, or unescaped XML characters at the reported location.",
        { line: parser.line, column: Math.max(1, parser.column) }
      )
    );
  });

  parser.on("opentag", (tag) => {
    if (stack.length >= MAX_XML_DEPTH) {
      abortWith(
        makeIssue(
          "NESTING_LIMIT_EXCEEDED",
          `XML nesting depth exceeds ${MAX_XML_DEPTH} levels.`,
          "Export a standard Google Product Reviews 2.5 XML feed without deeply nested custom elements.",
          { line: parser.line, column: Math.max(1, parser.column) }
        )
      );
    }

    const depth = stack.length;
    const line = parser.line;
    const column = Math.max(1, parser.column);
    let captureText = false;

    if (tag.uri || stack.at(-1)?.captureText ||
        (depth === 1 && ((tag.local === "version" && sawVersion) ||
        (tag.local === "reviews" && sawReviewsContainer))) ||
        (depth === 3 && tag.local === "review_id" && currentReview?.reviewId !== undefined)) {
      abortWith(makeIssue("INVALID_XML", "Unexpected namespace, nested value or repeated field.",
        "Use the original Google Product Reviews XML structure.", { line, column }));
    }
    if (depth === 0) {
      if (tag.local === "rss") {
        abortWith(
          makeIssue(
            "WRONG_FILE_SLOT",
            "This XML file has an <rss> root element (Product feed) in the Product reviews XML slot.",
            "Upload this file in the Product feed slot and choose a Product Reviews XML (<feed>) file here.",
            { line, column, field: tag.local }
          )
        );
      }
      if (tag.local !== "feed") {
        abortWith(
          makeIssue(
            "UNSUPPORTED_FORMAT",
            "Root XML element must be <feed> for Product Reviews XML.",
            "Choose a Google Product Reviews 2.5 XML file with a <feed> root element.",
            { line, column, field: tag.local }
          )
        );
      }
    } else if (depth === 1 && stack[0]?.local === "feed") {
      if (tag.local === "version") {
        captureText = true;
      } else if (tag.local === "reviews") {
        sawReviewsContainer = true;
      } else if (!FEED_ALLOWED_CHILDREN.has(tag.local)) {
        issues.push(
          makeIssue(
            "INVALID_XML",
            `Unexpected <${tag.local}> directly under <feed>; reviews must be nested under <feed><reviews>.`,
            "Wrap <review> elements inside <feed><reviews>...</reviews></feed>.",
            { line, column, field: tag.local }
          )
        );
      }
    } else if (depth === 2 && stack[1]?.local === "reviews" && stack[0]?.local === "feed") {
      if (tag.local === "review") {
        currentReview = {
          line,
          column,
          sawProducts: false,
          nextProductIndex: 0,
          relations: [],
          rowErrors: [],
        };
      } else {
        issues.push(
          makeIssue(
            "INVALID_XML",
            `Unexpected <${tag.local}> under <reviews>; expected <review>.`,
            "Ensure <reviews> only contains <review> elements.",
            { line, column, field: tag.local }
          )
        );
      }
    } else if (depth === 3 && stack[2]?.local === "review" && currentReview !== null) {
      if (tag.local === "review_id") {
        captureText = true;
      } else if (tag.local === "products") {
        currentReview.sawProducts = true;
      } else if (tag.local === "product") {
        issues.push(
          makeIssue(
            "INVALID_XML",
            "<product> must be wrapped inside <products> under <review>.",
            "Nest <product> elements inside <review><products>...</products></review>.",
            {
              line,
              column,
              field: "product",
              ...(currentReview.reviewId ? { reviewId: currentReview.reviewId } : {}),
            }
          )
        );
      }
      // Note: <reviewer> and <content> explicitly leave captureText = false and are discarded.
    } else if (
      depth === 4 &&
      stack[3]?.local === "products" &&
      stack[2]?.local === "review" &&
      currentReview !== null
    ) {
      if (tag.local === "product") {
        if (totalRelations >= limits.relations) {
          abortWith(
            makeIssue(
              "RELATION_LIMIT_EXCEEDED",
              `Review-product relation count exceeds the ${limits.relations.toLocaleString("en-US")} limit.`,
              "Split the reviews feed by market or date range so each snapshot has at most 20,000 review-product relations.",
              {
                line,
                column,
                field: "product",
                ...(currentReview.reviewId ? { reviewId: currentReview.reviewId } : {}),
              }
            )
          );
        }
        currentProduct = {
          productIndex: currentReview.nextProductIndex++,
          offerIds: [],
          gtins: [],
          brands: [],
          mpns: [],
          skus: [],
          itemGroupIds: [],
        };
      } else {
        issues.push(
          makeIssue(
            "INVALID_XML",
            `Unexpected <${tag.local}> under <products>; expected <product>.`,
            "Ensure <products> only contains <product> elements.",
            {
              line,
              column,
              field: tag.local,
              ...(currentReview.reviewId ? { reviewId: currentReview.reviewId } : {}),
            }
          )
        );
      }
    } else if (
      depth === 5 &&
      stack[4]?.local === "product" &&
      currentReview !== null &&
      currentProduct !== null
    ) {
      if (tag.local === "product_url") {
        captureText = true;
      } else if (!PRODUCT_ALLOWED_CHILDREN.has(tag.local)) {
        currentReview.rowErrors.push(
          makeIssue(
            "INVALID_XML",
            `Unexpected <${tag.local}> directly under <product>; IDs must be nested inside <product_ids>.`,
            "Nest product identifiers inside <product><product_ids><offer_ids><offer_id>...</offer_id></offer_ids></product_ids>.",
            {
              line,
              column,
              field: tag.local,
              reviewId: currentReview.reviewId ?? "",
              productIndex: currentProduct.productIndex,
            }
          )
        );
      }
    } else if (
      depth === 6 &&
      stack[5]?.local === "product_ids" &&
      stack[4]?.local === "product" &&
      currentReview !== null &&
      currentProduct !== null
    ) {
      if (!Object.hasOwn(PRODUCT_ID_CONTAINERS, tag.local)) {
        currentReview.rowErrors.push(
          makeIssue(
            "INVALID_XML",
            `Unexpected <${tag.local}> directly under <product_ids>; expected plural ID container (e.g. <offer_ids>).`,
            "Wrap each identifier tag in its plural container under <product_ids>.",
            {
              line,
              column,
              field: tag.local,
              reviewId: currentReview.reviewId ?? "",
              productIndex: currentProduct.productIndex,
            }
          )
        );
      }
    } else if (
      depth === 7 &&
      stack[5]?.local === "product_ids" &&
      currentReview !== null &&
      currentProduct !== null
    ) {
      const containerLocal = stack[6]?.local ?? "";
      const expectedItemTag = PRODUCT_ID_CONTAINERS[containerLocal];
      if (expectedItemTag && tag.local === expectedItemTag) {
        captureText = true;
      } else if (expectedItemTag) {
        currentReview.rowErrors.push(
          makeIssue(
            "INVALID_XML",
            `Unexpected <${tag.local}> inside <${containerLocal}>; expected <${expectedItemTag}>.`,
            `Use <${expectedItemTag}> elements inside <${containerLocal}>.`,
            {
              line,
              column,
              field: tag.local,
              reviewId: currentReview.reviewId ?? "",
              productIndex: currentProduct.productIndex,
            }
          )
        );
      }
    }

    stack.push({
      local: tag.local,
      charCount: 0,
      captureText,
      text: "",
      line,
      column,
    });
  });

  const handleChars = (chunk: string): void => {
    const top = stack[stack.length - 1];
    if (!top) return;
    top.charCount += chunk.length;
    if (top.charCount > MAX_NODE_CHARS) {
      abortWith(
        makeIssue(
          "NODE_SIZE_LIMIT_EXCEEDED",
          `An XML element exceeds the ${MAX_NODE_CHARS.toLocaleString("en-US")} character limit.`,
          "Trim oversized text elements before exporting the reviews feed.",
          { line: parser.line, column: Math.max(1, parser.column), field: top.local }
        )
      );
    }
    if (top.captureText) {
      top.text += chunk;
    }
  };

  parser.on("text", handleChars);
  parser.on("cdata", handleChars);

  parser.on("closetag", () => {
    const closed = stack.pop();
    if (!closed) return;

    const depthAfterPop = stack.length;

    if (depthAfterPop === 1 && stack[0]?.local === "feed" && closed.local === "version") {
      sawVersion = true;
      const version = closed.text.trim();
      if (version === "2.5") {
        format = "reviews_xml_2_5";
        readOnlyWarning = false;
      } else if (version === "2.4") {
        format = "reviews_xml_2_4";
        readOnlyWarning = true;
        issues.push(
          makeIssue(
            "LEGACY_2_4_READ_ONLY",
            "Product Reviews XML version 2.4 detected. This legacy format is read-only and cannot produce standard 2.5 matching conclusions.",
            "Upgrade your feed export to Google Product Reviews XML version 2.5 before running a full comparison.",
            { line: closed.line, column: closed.column, field: "version" },
            "warning"
          )
        );
      } else {
        abortWith(
          makeIssue(
            "UNSUPPORTED_VERSION",
            `Unsupported Product Reviews XML version "${version}". Only version 2.5 (and read-only 2.4 preview) is recognized.`,
            "Export the reviews feed using Google Product Reviews XML schema 2.5.",
            { line: closed.line, column: closed.column, field: "version" }
          )
        );
      }
      return;
    }

    if (
      depthAfterPop === 3 &&
      stack[2]?.local === "review" &&
      closed.local === "review_id" &&
      currentReview !== null
    ) {
      const trimmed = closed.text.trim();
      if (trimmed.length > 0 && currentReview.reviewId === undefined) {
        currentReview.reviewId = trimmed;
        currentReview.reviewIdLine = closed.line;
        currentReview.reviewIdCol = closed.column;
      }
      return;
    }

    if (
      depthAfterPop === 5 &&
      stack[4]?.local === "product" &&
      closed.local === "product_url" &&
      currentProduct !== null
    ) {
      const trimmed = closed.text.trim();
      if (trimmed.length > 0 && currentProduct.productUrl === undefined) {
        currentProduct.productUrl = scrubSensitiveUrl(trimmed);
      }
      return;
    }

    if (
      depthAfterPop === 7 &&
      stack[5]?.local === "product_ids" &&
      currentProduct !== null
    ) {
      const containerLocal = stack[6]?.local ?? "";
      if (containerLocal === "offer_ids" && closed.local === "offer_id") {
        // An empty sibling must not upgrade a partial reference to a direct match.
        if (closed.text.trim().length > 0) {
          currentProduct.offerIds.push(closed.text);
        } else {
          currentReview?.rowErrors.push(makeIssue("MISSING_REQUIRED_FIELD",
            "An offer reference is empty.", "Provide a verified Offer ID for each reference.",
            { line: closed.line, column: closed.column, field: "offer_id", productIndex: currentProduct.productIndex }));
        }
      } else if (containerLocal === "gtins" && closed.local === "gtin") {
        const v = closed.text.trim();
        if (v.length > 0) currentProduct.gtins.push(v);
      } else if (containerLocal === "brands" && closed.local === "brand") {
        const v = closed.text.trim();
        if (v.length > 0) currentProduct.brands.push(v);
      } else if (containerLocal === "mpns" && closed.local === "mpn") {
        const v = closed.text.trim();
        if (v.length > 0) currentProduct.mpns.push(v);
      } else if (containerLocal === "skus" && closed.local === "sku") {
        const v = closed.text.trim();
        if (v.length > 0) currentProduct.skus.push(v);
      } else if (containerLocal === "item_group_ids" && closed.local === "item_group_id") {
        const v = closed.text.trim();
        if (v.length > 0) currentProduct.itemGroupIds.push(v);
      }
      return;
    }

    if (
      depthAfterPop === 4 &&
      stack[3]?.local === "products" &&
      closed.local === "product" &&
      currentReview !== null &&
      currentProduct !== null
    ) {
      totalRelations += 1;
      currentReview.relations.push(currentProduct);
      currentProduct = null;
      return;
    }

    if (
      depthAfterPop === 2 &&
      stack[1]?.local === "reviews" &&
      closed.local === "review" &&
      currentReview !== null
    ) {
      const rev = currentReview;
      currentReview = null;

      if (!rev.reviewId || rev.reviewId.trim().length === 0) {
        issues.push(
          makeIssue(
            "MISSING_REQUIRED_FIELD",
            "A <review> element is missing a non-empty <review_id>.",
            "Ensure every <review> has a unique non-empty <review_id>.",
            { line: rev.line, column: rev.column, field: "review_id" }
          )
        );
        return;
      }

      if (seenReviewIds.has(rev.reviewId)) {
        issues.push(
          makeIssue(
            "DUPLICATE_REVIEW_ID",
            "Duplicate <review_id> found in the reviews feed.",
            "Deduplicate <review_id> values so each review has a unique identifier.",
            {
              line: rev.reviewIdLine ?? rev.line,
              column: rev.reviewIdCol ?? rev.column,
              field: "review_id",
              reviewId: rev.reviewId,
            }
          )
        );
        return;
      }

      seenReviewIds.add(rev.reviewId);

      if (!rev.sawProducts || rev.relations.length === 0) {
        issues.push(
          makeIssue(
            "MISSING_REQUIRED_FIELD",
            "A <review> element is missing the required <products> container.",
            "Add <products><product>...</product></products> to each <review>.",
            {
              line: rev.line,
              column: rev.column,
              field: "products",
              reviewId: rev.reviewId,
            }
          )
        );
        return;
      }

      const finalRelations: ReviewProductRelation[] = rev.relations.map((rel) => ({
        reviewId: rev.reviewId!,
        productIndex: rel.productIndex,
        offerIds: rel.offerIds,
        gtins: rel.gtins,
        brands: rel.brands,
        mpns: rel.mpns,
        skus: rel.skus,
        itemGroupIds: rel.itemGroupIds,
        ...(rel.productUrl !== undefined ? { productUrl: rel.productUrl } : {}),
      }));

      reviews.push({
        reviewId: rev.reviewId,
        relations: finalRelations,
      });

      for (const rowErr of rev.rowErrors) {
        rowErrors.push({
          ...rowErr,
          location: {
            ...rowErr.location,
            reviewId: rev.reviewId,
          },
        });
      }
    }
  });

  try {
    parser.write(cleanText);
    parser.close();
  } catch (err) {
    if (err instanceof AbortXmlParseError) {
      issues.push(err.issue);
      return { format, readOnlyWarning, reviews, rowErrors, issues };
    }
    issues.push(
      makeIssue(
        "INVALID_XML",
        "Product Reviews XML could not be parsed.",
        "Check that the XML file is well-formed UTF-8 Product Reviews XML.",
        { line: parser.line, column: Math.max(1, parser.column) }
      )
    );
    return { format, readOnlyWarning, reviews, rowErrors, issues };
  }

  if (!sawVersion) {
    issues.push(
      makeIssue(
        "MISSING_REQUIRED_FIELD",
        "Reviews feed is missing the required <feed><version> element.",
        "Include <version>2.5</version> directly under <feed>.",
        { field: "version" }
      )
    );
  }

  if (!sawReviewsContainer || reviews.length === 0 || totalRelations === 0) {
    issues.push(
      makeIssue(
        "ZERO_RECORDS",
        "Reviews feed contains zero valid review-product relations.",
        "Export a Product Reviews XML file containing at least one <review> with a <product> element."
      )
    );
  }

  return { format, readOnlyWarning, reviews, rowErrors, issues };
}
