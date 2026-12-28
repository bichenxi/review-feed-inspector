import Papa from "papaparse";
import { SaxesParser } from "saxes";
import { scrubSensitiveUrl } from "./normalize";
import { limits } from "./preflight";
import type {
  ErrorLocation,
  FeedErrorCode,
  FeedIssue,
  ParseProductResult,
  Product,
  ProductFormat,
} from "./types";

const GOOGLE_BASE_NS = "http://base.google.com/ns/1.0";
const MAX_XML_DEPTH = 32;
const MAX_NODE_CHARS = 100_000;

const TARGET_PRODUCT_HEADERS = new Set<string>([
  "id",
  "gtin",
  "brand",
  "mpn",
  "item_group_id",
  "link",
  "sku",
]);

type TargetProductHeader =
  | "id"
  | "gtin"
  | "brand"
  | "mpn"
  | "item_group_id"
  | "link"
  | "sku";

const PRODUCT_XML_FIELDS = new Set<string>([
  "id",
  "gtin",
  "brand",
  "mpn",
  "sku",
  "item_group_id",
  "link",
]);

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
  uri: string;
  charCount: number;
  captureText: boolean;
  text: string;
}

interface PendingXmlItem {
  line: number;
  column: number;
  rawId?: string;
  gtins: string[];
  brand?: string;
  mpn?: string;
  sku?: string;
  itemGroupId?: string;
  namespacedLink?: string;
  fallbackLink?: string;
}

function parseProductXml(text: string): ParseProductResult {
  const products: Product[] = [];
  const previewOfferIds: string[] = [];
  const issues: FeedIssue[] = [];
  const missingFieldCounts = { id: 0 };
  let duplicateIdCount = 0;

  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) {
    issues.push(
      makeIssue(
        "UNSAFE_XML",
        "DTD and entity declarations are unsupported in product XML feeds.",
        "Export a plain RSS 2.0 XML feed without DOCTYPE or ENTITY declarations."
      )
    );
    return {
      format: null,
      products,
      previewOfferIds,
      missingFieldCounts,
      duplicateIdCount,
      issues,
    };
  }

  const parser = new SaxesParser({
    xmlns: true,
    position: true,
    fragment: false,
  });

  const stack: XmlStackFrame[] = [];
  const seenOfferIds = new Set<string>();
  let format: ProductFormat | null = "rss_xml";
  let sawChannel = false;
  let totalItemsSeen = 0;
  let currentItem: PendingXmlItem | null = null;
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
          "Re-export the product feed encoded as UTF-8 and update the XML encoding declaration to UTF-8.",
          { line: parser.line, column: Math.max(1, parser.column), field: "encoding" }
        )
      );
    }
  });

  parser.on("doctype", () => {
    abortWith(
      makeIssue(
        "UNSAFE_XML",
        "DTD declarations are unsupported in product XML feeds.",
        "Remove the DOCTYPE declaration and re-export plain RSS 2.0 XML.",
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
        "Product XML is malformed or truncated.",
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
          "Export a flat RSS 2.0 product feed without deeply nested custom elements.",
          { line: parser.line, column: Math.max(1, parser.column) }
        )
      );
    }

    const depth = stack.length;
    const line = parser.line;
    const column = Math.max(1, parser.column);

    if (depth === 0) {
      if (tag.local === "feed") {
        format = null;
        abortWith(
          makeIssue(
            "WRONG_FILE_SLOT",
            "This XML file has a <feed> root element (Product Reviews XML) in the Product feed slot.",
            "Upload this file in the Product reviews XML slot and choose an RSS 2.0 product feed here.",
            { line, column, field: tag.local }
          )
        );
      }
      if (tag.local !== "rss") {
        format = null;
        abortWith(
          makeIssue(
            "UNSUPPORTED_FORMAT",
            "Root XML element must be <rss> for product XML feeds.",
            "Choose a Google Shopping RSS 2.0 XML, CSV, or TSV product feed.",
            { line, column, field: tag.local }
          )
        );
      }
      const versionAttr = tag.attributes.version;
      if (versionAttr !== undefined && versionAttr.value.trim() !== "2.0") {
        format = null;
        abortWith(
          makeIssue(
            "UNSUPPORTED_FORMAT",
            "Only RSS version 2.0 product XML feeds are supported.",
            "Export the product catalog as RSS 2.0 XML, CSV, or TSV.",
            { line, column, field: "version" }
          )
        );
      }
    } else if (depth === 1 && stack[0]?.local === "rss") {
      if (tag.local === "channel") {
        sawChannel = true;
      } else {
        abortWith(
          makeIssue(
            "INVALID_XML",
            "Unexpected element directly under <rss>; expected <channel>.",
            "Wrap product <item> elements inside <rss><channel>...</channel></rss>.",
            { line, column, field: tag.local }
          )
        );
      }
    } else if (depth === 2 && stack[1]?.local === "channel" && tag.local === "item") {
      if (totalItemsSeen >= limits.products) {
        abortWith(
          makeIssue(
            "PRODUCT_LIMIT_EXCEEDED",
            `Product count exceeds the ${limits.products.toLocaleString("en-US")} product limit.`,
            "Split the product feed by market or category so each snapshot has at most 10,000 products.",
            { line, column, field: "item" }
          )
        );
      }
      totalItemsSeen += 1;
      currentItem = {
        line,
        column,
        gtins: [],
      };
    }

    const inItemDirectChild =
      depth === 3 &&
      stack[2]?.local === "item" &&
      currentItem !== null &&
      ((tag.uri === GOOGLE_BASE_NS && PRODUCT_XML_FIELDS.has(tag.local)) ||
        (tag.uri === "" && tag.local === "link"));

    stack.push({
      local: tag.local,
      uri: tag.uri,
      charCount: 0,
      captureText: inItemDirectChild,
      text: "",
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
          "Trim oversized text fields before exporting the product feed.",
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

    if (stack.length === 3 && currentItem !== null) {
      if (closed.uri === GOOGLE_BASE_NS) {
        if (closed.local === "id") {
          if (currentItem.rawId !== undefined) {
            abortWith(makeIssue("INVALID_XML", "An item contains multiple product IDs.",
              "Use exactly one g:id per item.", {line: currentItem.line, column: currentItem.column, field: "id"}));
          }
          currentItem.rawId = closed.text;
        } else if (closed.local === "gtin") {
          const trimmed = closed.text.trim();
          if (trimmed.length > 0) {
            currentItem.gtins.push(trimmed);
          }
        } else if (closed.local === "brand") {
          const trimmed = closed.text.trim();
          if (trimmed.length > 0 && currentItem.brand === undefined) {
            currentItem.brand = trimmed;
          }
        } else if (closed.local === "mpn") {
          const trimmed = closed.text.trim();
          if (trimmed.length > 0 && currentItem.mpn === undefined) {
            currentItem.mpn = trimmed;
          }
        } else if (closed.local === "sku") {
          const trimmed = closed.text.trim();
          if (trimmed.length > 0 && currentItem.sku === undefined) {
            currentItem.sku = trimmed;
          }
        } else if (closed.local === "item_group_id") {
          const trimmed = closed.text.trim();
          if (trimmed.length > 0 && currentItem.itemGroupId === undefined) {
            currentItem.itemGroupId = trimmed;
          }
        } else if (closed.local === "link") {
          const trimmed = closed.text.trim();
          if (trimmed.length > 0 && currentItem.namespacedLink === undefined) {
            const scrubbed = scrubSensitiveUrl(trimmed);
            if (scrubbed.length > 0) {
              currentItem.namespacedLink = scrubbed;
            }
          }
        }
      } else if (closed.uri === "" && closed.local === "link") {
        const trimmed = closed.text.trim();
        if (trimmed.length > 0 && currentItem.fallbackLink === undefined) {
          const scrubbed = scrubSensitiveUrl(trimmed);
          if (scrubbed.length > 0) {
            currentItem.fallbackLink = scrubbed;
          }
        }
      }
      return;
    }

    if (stack.length === 2 && closed.local === "item" && currentItem !== null) {
      const item = currentItem;
      currentItem = null;

      if (item.rawId === undefined || item.rawId.trim().length === 0) {
        missingFieldCounts.id += 1;
        issues.push(
          makeIssue(
            "MISSING_REQUIRED_FIELD",
            "A product <item> is missing a non-empty <g:id> value.",
            "Ensure every product <item> includes a non-empty <g:id>.",
            { line: item.line, column: item.column, field: "id" }
          )
        );
        return;
      }

      if (seenOfferIds.has(item.rawId)) {
        duplicateIdCount += 1;
        issues.push(
          makeIssue(
            "DUPLICATE_PRODUCT_ID",
            "Duplicate exact product Offer ID found in the product feed.",
            "Deduplicate product IDs so each product variant has a unique Offer ID.",
            { line: item.line, column: item.column, field: "id" }
          )
        );
      } else {
        seenOfferIds.add(item.rawId);
      }

      const resolvedLink = item.namespacedLink ?? item.fallbackLink;
      const product: Product = {
        offerId: item.rawId,
        gtins: item.gtins,
        ...(item.brand !== undefined ? { brand: item.brand } : {}),
        ...(item.mpn !== undefined ? { mpn: item.mpn } : {}),
        ...(item.sku !== undefined ? { sku: item.sku } : {}),
        ...(item.itemGroupId !== undefined ? { itemGroupId: item.itemGroupId } : {}),
        ...(resolvedLink !== undefined ? { link: resolvedLink } : {}),
      };
      products.push(product);
      if (previewOfferIds.length < 5 && !previewOfferIds.includes(item.rawId)) {
        previewOfferIds.push(item.rawId);
      }
    }
  });

  try {
    parser.write(text);
    parser.close();
  } catch (err) {
    if (err instanceof AbortXmlParseError) {
      issues.push(err.issue);
      return {
        format,
        products,
        previewOfferIds,
        missingFieldCounts,
        duplicateIdCount,
        issues,
      };
    }
    issues.push(
      makeIssue(
        "INVALID_XML",
        "Product XML could not be parsed.",
        "Check that the XML file is well-formed UTF-8 RSS 2.0.",
        { line: parser.line, column: Math.max(1, parser.column) }
      )
    );
    return {
      format,
      products,
      previewOfferIds,
      missingFieldCounts,
      duplicateIdCount,
      issues,
    };
  }

  if (!sawChannel) {
    issues.push(
      makeIssue(
        "INVALID_XML",
        "RSS feed is missing the required <channel> element.",
        "Ensure the RSS 2.0 product feed contains <rss><channel>...</channel></rss>."
      )
    );
  } else if (totalItemsSeen === 0) {
    issues.push(
      makeIssue(
        "ZERO_RECORDS",
        "Product feed contains zero <item> records.",
        "Export a product snapshot that contains at least one product item."
      )
    );
  }

  return {
    format,
    products,
    previewOfferIds,
    missingFieldCounts,
    duplicateIdCount,
    issues,
  };
}

function firstNonBlankHeaderRecord(text: string): string {
  let pos = 0;
  while (pos < text.length) {
    const start = pos;
    let inQuotes = false;
    let atFieldStart = true;
    let recordEnd = text.length;
    let nextPos = text.length;

    for (let i = start; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (inQuotes) {
        if (ch === 34 /* " */) {
          if (text.charCodeAt(i + 1) === 34) {
            i += 1;
          } else {
            inQuotes = false;
          }
        }
      } else {
        if (ch === 34 /* " */ && atFieldStart) {
          inQuotes = true;
          atFieldStart = false;
        } else if (ch === 44 /* , */ || ch === 9 /* \t */) {
          atFieldStart = true;
        } else if (ch === 10 /* \n */) {
          recordEnd = i;
          nextPos = i + 1;
          break;
        } else if (ch === 13 /* \r */) {
          recordEnd = i;
          nextPos = text.charCodeAt(i + 1) === 10 ? i + 2 : i + 1;
          break;
        } else {
          atFieldStart = false;
        }
      }
    }

    const record = text.slice(start, recordEnd);
    if (record.trim().length > 0) {
      return record;
    }
    pos = nextPos;
  }
  return "";
}

function countLineBreaks(segment: string): number {
  let count = 0;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment.charCodeAt(i);
    if (ch === 13) {
      count += 1;
      if (segment.charCodeAt(i + 1) === 10) {
        i += 1;
      }
    } else if (ch === 10) {
      count += 1;
    }
  }
  return count;
}

function detectCsvOrTsv(headerLine: string): {
  delimiter: "," | "\t";
  format: "csv" | "tsv";
} | null {
  if (!headerLine) return null;

  const tabParsed = Papa.parse<string[]>(headerLine, {
    delimiter: "\t",
    header: false,
    dynamicTyping: false,
    worker: false,
  });
  const commaParsed = Papa.parse<string[]>(headerLine, {
    delimiter: ",",
    header: false,
    dynamicTyping: false,
    worker: false,
  });

  const tabCells = tabParsed.data[0] ?? [];
  const commaCells = commaParsed.data[0] ?? [];

  const tabHasId = tabCells.includes("id");
  const commaHasId = commaCells.includes("id");

  if (tabHasId && !commaHasId) {
    return { delimiter: "\t", format: "tsv" };
  }
  if (commaHasId) {
    return { delimiter: ",", format: "csv" };
  }

  const tabHasTarget = tabCells.some((c) => TARGET_PRODUCT_HEADERS.has(c));
  const commaHasTarget = commaCells.some((c) => TARGET_PRODUCT_HEADERS.has(c));

  if (tabHasTarget && !commaHasTarget) {
    return { delimiter: "\t", format: "tsv" };
  }
  if (commaHasTarget) {
    return { delimiter: ",", format: "csv" };
  }
  return null;
}

function parseProductDelimited(text: string): ParseProductResult {
  const products: Product[] = [];
  const previewOfferIds: string[] = [];
  const issues: FeedIssue[] = [];
  const missingFieldCounts = { id: 0 };
  let duplicateIdCount = 0;

  const headerLine = firstNonBlankHeaderRecord(text);
  const detected = detectCsvOrTsv(headerLine);
  if (!detected) {
    issues.push(
      makeIssue(
        "UNSUPPORTED_FORMAT",
        "Could not detect an RSS 2.0 XML, CSV, or TSV product feed with an `id` column.",
        "Export your product catalog as RSS 2.0 XML or comma/tab-delimited CSV/TSV with an `id` header.",
        { row: 1 }
      )
    );
    return {
      format: null,
      products,
      previewOfferIds,
      missingFieldCounts,
      duplicateIdCount,
      issues,
    };
  }

  const { delimiter, format } = detected;
  const seenOfferIds = new Set<string>();
  let prevCursor = 0;
  let currentPhysicalRow = 1;
  let headerCols: string[] | null = null;
  const colIndexMap: Partial<Record<TargetProductHeader, number>> = {};
  let dataRowsSeen = 0;
  let aborted = false;

  Papa.parse<string[]>(text, {
    delimiter,
    header: false,
    dynamicTyping: false,
    skipEmptyLines: false,
    worker: false,
    step: (results, parser) => {
      if (aborted) return;

      const rowStart = currentPhysicalRow;
      const cursor = results.meta.cursor;
      if (typeof cursor === "number" && cursor > prevCursor) {
        currentPhysicalRow += countLineBreaks(text.slice(prevCursor, cursor));
        prevCursor = cursor;
      }

      const row = results.data;

      if (results.errors.length > 0) {
        aborted = true;
        parser.abort();
        const isFieldMismatch = results.errors.some((e) => e.type === "FieldMismatch");
        issues.push(
          makeIssue(
            isFieldMismatch ? "ROW_COLUMN_MISMATCH" : "INVALID_CSV",
            isFieldMismatch
              ? "CSV/TSV row column count does not match the header."
              : "Malformed CSV/TSV quoting detected.",
            "Fix unclosed quotes or extra delimiters at the reported row and re-export.",
            { row: rowStart }
          )
        );
        return;
      }

      if (row.length === 1 && row[0] === "") {
        return;
      }

      if (headerCols === null) {
        headerCols = row;
        for (let idx = 0; idx < headerCols.length; idx++) {
          const colName = headerCols[idx] ?? "";
          if (TARGET_PRODUCT_HEADERS.has(colName)) {
            const key = colName as TargetProductHeader;
            if (colIndexMap[key] !== undefined) {
              aborted = true;
              parser.abort();
              issues.push(
                makeIssue(
                  "DUPLICATE_COLUMN",
                  `Duplicate target column header "${key}".`,
                  "Remove or rename duplicate target columns so each recognized column appears once.",
                  { row: rowStart, field: key }
                )
              );
              return;
            }
            colIndexMap[key] = idx;
          }
        }

        if (colIndexMap.id === undefined) {
          aborted = true;
          parser.abort();
          issues.push(
            makeIssue(
              "MISSING_REQUIRED_FIELD",
              'Product CSV/TSV is missing the required "id" header column.',
              'Ensure the header row includes an exact lowercase "id" column.',
              { row: rowStart, field: "id" }
            )
          );
        }
        return;
      }

      if (row.length !== headerCols.length) {
        aborted = true;
        parser.abort();
        issues.push(
          makeIssue(
            "ROW_COLUMN_MISMATCH",
            `Row has ${row.length} columns but header has ${headerCols.length} columns.`,
            "Ensure every row has the same number of columns as the header row and quote fields containing delimiters.",
            { row: rowStart }
          )
        );
        return;
      }

      if (dataRowsSeen >= limits.products) {
        aborted = true;
        parser.abort();
        issues.push(
          makeIssue(
            "PRODUCT_LIMIT_EXCEEDED",
            `Product count exceeds the ${limits.products.toLocaleString("en-US")} product limit.`,
            "Split the product feed by market or category so each snapshot has at most 10,000 products.",
            { row: rowStart }
          )
        );
        return;
      }

      dataRowsSeen += 1;

      const idIdx = colIndexMap.id!;
      const rawId = row[idIdx] ?? "";
      if (rawId.trim().length === 0) {
        missingFieldCounts.id += 1;
        issues.push(
          makeIssue(
            "MISSING_REQUIRED_FIELD",
            "A product row is missing a non-empty id value.",
            "Populate the id column for every product row.",
            { row: rowStart, field: "id" }
          )
        );
        return;
      }

      if (seenOfferIds.has(rawId)) {
        duplicateIdCount += 1;
        issues.push(
          makeIssue(
            "DUPLICATE_PRODUCT_ID",
            "Duplicate exact product Offer ID found in the product feed.",
            "Deduplicate product IDs so each product variant has a unique id.",
            { row: rowStart, field: "id" }
          )
        );
      } else {
        seenOfferIds.add(rawId);
      }

      const readTrimmed = (key: TargetProductHeader): string | undefined => {
        const colIdx = colIndexMap[key];
        if (colIdx === undefined) return undefined;
        const val = (row[colIdx] ?? "").trim();
        return val.length > 0 ? val : undefined;
      };

      const gtin = readTrimmed("gtin");
      const brand = readTrimmed("brand");
      const mpn = readTrimmed("mpn");
      const sku = readTrimmed("sku");
      const itemGroupId = readTrimmed("item_group_id");
      const rawLink = readTrimmed("link");
      const link = rawLink !== undefined ? scrubSensitiveUrl(rawLink) : undefined;

      const product: Product = {
        offerId: rawId,
        gtins: gtin !== undefined ? [gtin] : [],
        ...(brand !== undefined ? { brand } : {}),
        ...(mpn !== undefined ? { mpn } : {}),
        ...(sku !== undefined ? { sku } : {}),
        ...(itemGroupId !== undefined ? { itemGroupId } : {}),
        ...(link !== undefined && link.length > 0 ? { link } : {}),
      };

      products.push(product);
      if (previewOfferIds.length < 5 && !previewOfferIds.includes(rawId)) {
        previewOfferIds.push(rawId);
      }
    },
  });

  if (!aborted && dataRowsSeen === 0) {
    issues.push(
      makeIssue(
        "ZERO_RECORDS",
        "Product CSV/TSV contains zero product rows.",
        "Export a product snapshot that includes at least one product data row."
      )
    );
  }

  return {
    format,
    products,
    previewOfferIds,
    missingFieldCounts,
    duplicateIdCount,
    issues,
  };
}

export function parseProductFeed(text: string): ParseProductResult {
  const cleanText = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const trimmedStart = cleanText.trimStart();

  if (!trimmedStart) {
    return {
      format: null,
      products: [],
      previewOfferIds: [],
      missingFieldCounts: { id: 0 },
      duplicateIdCount: 0,
      issues: [
        makeIssue(
          "EMPTY",
          "Product feed is empty.",
          "Choose a non-empty RSS 2.0 XML, CSV, or TSV product feed."
        ),
      ],
    };
  }

  if (trimmedStart.startsWith("<")) {
    return parseProductXml(cleanText);
  }

  return parseProductDelimited(cleanText);
}
