import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const url = "https://www.google.com/shopping/reviews/schema/product/2.5/product_reviews.xsd";
const schema = ".cache/product_reviews-2.5.xsd";
const expected = "8632ce08ecb56da2fa8e5c84da7167981d8703c239ba331e4616f0bb8e147a75";
const cached = existsSync(schema);
const bytes = cached ? readFileSync(schema) : execFileSync("curl", [
  "--fail", "--silent", "--show-error", "--retry", "2", "--max-time", "30", url,
]);
if (createHash("sha256").update(bytes).digest("hex") !== expected) {
  throw new Error("Google XSD changed. Review the schema before updating its pinned hash.");
}
if (!cached) {
  mkdirSync(".cache", { recursive: true });
  writeFileSync(schema, bytes);
}
execFileSync("xmllint", ["--nonet", "--noout", "--schema", schema, "fixtures/synthetic/reviews.xml"], { stdio: "inherit" });
