import { existsSync } from "node:fs";
import { register } from "node:module";
import os from "node:os";
import { performance } from "node:perf_hooks";

const resolverSource = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !specifier.endsWith(".ts") &&
    !specifier.endsWith(".js") &&
    !specifier.endsWith(".mjs") &&
    !specifier.endsWith(".json")
  ) {
    const candidate = new URL(specifier + ".ts", context.parentURL);
    if (existsSync(fileURLToPath(candidate))) {
      return nextResolve(candidate.href, context);
    }
  }
  return nextResolve(specifier, context);
}
`;

register(
  `data:text/javascript;base64,${Buffer.from(resolverSource).toString("base64")}`
);

const {
  downloadAuditCsv,
  prepareSlot,
  runAuditSession,
} = await import("../lib/feed/worker-session.ts");

function computeGtin14(index) {
  const base13 = String(100_000_000_000 + index).padStart(13, "0");
  let sum = 0;
  for (let i = base13.length - 1, pos = 0; i >= 0; i--, pos++) {
    const digit = Number(base13[i]);
    sum += digit * (pos % 2 === 0 ? 3 : 1);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base13}${check}`;
}

function generateSyntheticScaleFeeds(productCount = 10_000, relationCount = 20_000) {
  const xmlItems = [];
  const csvRows = ["id,gtin,brand,mpn,item_group_id,sku,link"];
  const gtins = new Array(productCount);

  for (let i = 0; i < productCount; i++) {
    const id = `BENCH-${String(i).padStart(5, "0")}`;
    const gtin = computeGtin14(i);
    gtins[i] = gtin;
    const brand = `Brand${i % 50}`;
    const mpn = `MPN-${String(i).padStart(5, "0")}`;
    const groupId = `GRP-${String(Math.floor(i / 4)).padStart(4, "0")}`;
    const sku = `SKU-${String(i).padStart(5, "0")}`;
    const link = `https://shop.example.invalid/item/${Math.floor(i / 4)}?variant=${i}`;

    xmlItems.push(
      `<item><g:id>${id}</g:id><g:gtin>${gtin}</g:gtin><g:brand>${brand}</g:brand><g:mpn>${mpn}</g:mpn><g:item_group_id>${groupId}</g:item_group_id><g:sku>${sku}</g:sku><g:link>${link}</g:link></item>`
    );
    csvRows.push(`${id},${gtin},${brand},${mpn},${groupId},${sku},${link}`);
  }

  const productsXml =
    '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>' +
    xmlItems.join("") +
    "</channel></rss>";
  const productsCsv = csvRows.join("\n");

  const reviewParts = [
    '<?xml version="1.0" encoding="UTF-8"?><feed><version>2.5</version><reviews>',
  ];

  // Emit 10,000 reviews with 2 <product> relations each = 20,000 relations
  const reviewCount = Math.floor(relationCount / 2);
  let relIdx = 0;
  for (let r = 0; r < reviewCount; r++) {
    reviewParts.push(`<review><review_id>REV-${String(r).padStart(5, "0")}</review_id><products>`);
    for (let k = 0; k < 2; k++) {
      const pIdx = relIdx % productCount;
      const id = `BENCH-${String(pIdx).padStart(5, "0")}`;
      const bucket = relIdx % 20;

      if (bucket < 10) {
        // 50% exact Offer ID
        reviewParts.push(
          `<product><product_ids><offer_ids><offer_id>${id}</offer_id></offer_ids></product_ids></product>`
        );
      } else if (bucket < 13) {
        // 15% GTIN candidate
        reviewParts.push(
          `<product><product_ids><offer_ids><offer_id>MISSING-${relIdx}</offer_id></offer_ids><gtins><gtin>${gtins[pIdx]}</gtin></gtins></product_ids></product>`
        );
      } else if (bucket < 16) {
        // 15% Brand+MPN candidate
        reviewParts.push(
          `<product><product_ids><brands><brand>Brand${pIdx % 50}</brand></brands><mpns><mpn>MPN-${String(pIdx).padStart(5, "0")}</mpn></mpns></product_ids></product>`
        );
      } else if (bucket < 18) {
        // 10% Ambiguous (item_group_id only)
        const groupId = `GRP-${String(Math.floor(pIdx / 4)).padStart(4, "0")}`;
        reviewParts.push(
          `<product><product_ids><item_group_ids><item_group_id>${groupId}</item_group_id></item_group_ids></product_ids></product>`
        );
      } else if (bucket === 18) {
        // 5% Conflict (offer_id -> pIdx, gtin -> next product)
        const otherIdx = (pIdx + 1) % productCount;
        reviewParts.push(
          `<product><product_ids><offer_ids><offer_id>${id}</offer_id></offer_ids><gtins><gtin>${gtins[otherIdx]}</gtin></gtins></product_ids></product>`
        );
      } else {
        // 5% Unmatched
        reviewParts.push(
          `<product><product_ids><offer_ids><offer_id>UNMATCHED-${relIdx}</offer_id></offer_ids></product_ids></product>`
        );
      }
      relIdx += 1;
    }
    reviewParts.push("</products></review>");
  }
  reviewParts.push("</reviews></feed>");
  const reviewsXml = reviewParts.join("");

  return { productsXml, productsCsv, reviewsXml };
}

async function measureRun(label, productBlob, reviewsBlob) {
  const t0 = performance.now();
  const preparedProduct = await prepareSlot("product", productBlob, "local");
  const t1 = performance.now();
  const preparedReviews = await prepareSlot("reviews", reviewsBlob, "local");
  const t2 = performance.now();

  if (!preparedProduct.ok || !preparedProduct.parsedProduct) {
    throw new Error(`Product prepare failed in ${label}`);
  }
  if (!preparedReviews.ok || !preparedReviews.parsedReviews) {
    throw new Error(`Reviews prepare failed in ${label}`);
  }

  const auditResult = runAuditSession({
    product: preparedProduct.parsedProduct,
    reviews: preparedReviews.parsedReviews,
    scope: {
      sameMerchant: true,
      sameMarket: true,
      sameLanguage: true,
    },
    pageSize: 50,
  });
  const t3 = performance.now();

  if (!auditResult.ok || !auditResult.session || !auditResult.summary) {
    throw new Error(`runAuditSession failed in ${label}`);
  }

  const csvBlob = downloadAuditCsv(auditResult.session);
  const t4 = performance.now();

  return {
    label,
    products: auditResult.summary.products,
    reviews: auditResult.summary.reviews,
    relations: auditResult.summary.relations,
    byStatus: auditResult.summary.byStatus,
    csvBytes: csvBlob.size,
    timingsMs: {
      prepareProduct: Number((t1 - t0).toFixed(2)),
      prepareReviews: Number((t2 - t1).toFixed(2)),
      runAudit: Number((t3 - t2).toFixed(2)),
      downloadCsv: Number((t4 - t3).toFixed(2)),
      total: Number((t4 - t0).toFixed(2)),
    },
  };
}

if (!existsSync("lib/feed/worker-session.ts")) {
  throw new Error("Run scripts/benchmark.mjs from the repository root.");
}

const { productsXml, productsCsv, reviewsXml } = generateSyntheticScaleFeeds(10_000, 20_000);
const xmlBlob = new Blob([productsXml], { type: "application/xml" });
const csvBlob = new Blob([productsCsv], { type: "text/csv" });
const revBlob = new Blob([reviewsXml], { type: "application/xml" });

const coldXml = await measureRun("cold-xml", xmlBlob, revBlob);
const warmXml = await measureRun("warm-xml", xmlBlob, revBlob);
const warmCsv = await measureRun("warm-csv", csvBlob, revBlob);

const mem = process.memoryUsage();
const cpu = os.cpus()[0]?.model ?? "unknown";

const report = {
  environment: {
    node: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    cpu,
    cores: os.cpus().length,
  },
  inputBytes: {
    productsXml: xmlBlob.size,
    productsCsv: csvBlob.size,
    reviewsXml: revBlob.size,
  },
  runs: [coldXml, warmXml, warmCsv],
  memoryBytes: {
    rss: mem.rss,
    heapTotal: mem.heapTotal,
    heapUsed: mem.heapUsed,
  },
};

console.log(JSON.stringify(report, null, 2));

for (const run of report.runs) {
  if (run.products !== 10_000 || run.relations !== 20_000) {
    throw new Error(`Unexpected scale counts for ${run.label}: ${JSON.stringify(run)}`);
  }
  if (run.timingsMs.total > 3000) {
    throw new Error(`Scale benchmark exceeded 3000ms target on ${run.label}: ${run.timingsMs.total}ms`);
  }
}
