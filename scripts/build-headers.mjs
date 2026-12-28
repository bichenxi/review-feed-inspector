import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SECURITY_HEADERS = [
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: no-referrer",
  "  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
];

function isDisallowedHost(hostname) {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower === "127.0.0.1" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower === "pages.dev" ||
    lower.endsWith(".pages.dev")
  );
}

function isIndexableProduction(env) {
  if (env.NEXT_PUBLIC_SITE_MODE !== "production") return false;
  const rawOrigin = env.NEXT_PUBLIC_SITE_ORIGIN?.trim();
  if (!rawOrigin) return false;
  let parsed;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (!parsed.hostname || isDisallowedHost(parsed.hostname)) return false;
  if (parsed.pathname !== "/" && parsed.pathname !== "") return false;
  if (parsed.search !== "" || parsed.hash !== "") return false;
  return true;
}

function buildHeadersContent(isIndexable) {
  const lines = ["/*"];
  if (!isIndexable) {
    lines.push("  X-Robots-Tag: noindex, nofollow");
  }
  lines.push(...SECURITY_HEADERS);
  return `${lines.join("\n")}\n`;
}

const outDir = resolve("out");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  resolve(outDir, "_headers"),
  buildHeadersContent(isIndexableProduction(process.env)),
  "utf8"
);
