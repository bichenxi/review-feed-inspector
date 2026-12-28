// Offline by default. Only --live reads the explicitly supplied production host.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SITE_ROUTES, getSiteConfig } from "../lib/site-config.ts";

const [mode, origin] = process.argv.slice(2);
assert(["--production","--preview","--live"].includes(mode), "Choose --production ORIGIN, --preview or --live ORIGIN");
const live = mode === "--live";
const production = mode !== "--preview";
if (production) {
  const config = getSiteConfig({ NEXT_PUBLIC_SITE_MODE: "production", NEXT_PUBLIC_SITE_ORIGIN: origin });
  assert(config.indexable && config.origin === origin, "Expected a public HTTPS origin without a trailing slash");
}

async function get(path, status = 200) {
  if (!live) {
    const file = status === 404 ? "/404.html" : path.endsWith("/") ? path + "index.html" : path;
    return readFileSync("out" + file, "utf8");
  }
  const response = await fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, status, path);
  const h = response.headers;
  assert(!h.has("x-robots-tag"), path + " unexpected X-Robots-Tag");
  assert.match(h.get("content-security-policy") ?? "", /worker-src 'self'/);
  assert.equal(h.get("x-content-type-options"), "nosniff");
  assert.equal(h.get("referrer-policy"), "no-referrer");
  return response.text();
}

if (!live) {
  const headers = readFileSync("out/_headers","utf8");
  assert.equal(/X-Robots-Tag: noindex/i.test(headers), !production);
  assert.match(headers, /worker-src 'self'/);
}
const titles = new Set();
for (const path of SITE_ROUTES) {
  const html = await get(path);
  const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(canonical, production ? [origin + path] : [], path);
  assert.equal(html.match(/<h1[ >]/g)?.length, 1, path);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  assert(title && !titles.has(title), path);
  titles.add(title);
  assert.match(html, /<meta name="description" content="[^"]+"/);
  assert.match(html, production ? /name="robots" content="index, follow"/ : /name="robots" content="noindex/);
}
const robots = await get("/robots.txt");
if (production) {
  assert(robots.includes("Sitemap: " + origin + "/sitemap.xml"));
  assert.match(robots, /^Allow: \/$/m);
  assert.doesNotMatch(robots, /^Disallow:/m);
} else {
  assert.match(robots, /^Disallow: \/$/m);
  assert(!robots.includes("Sitemap:"));
}
const sitemap = await get("/sitemap.xml");
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
assert.deepEqual(urls.sort(), production ? SITE_ROUTES.map(p => origin + p).sort() : []);
await get("/__rfi-missing-route-check__/", 404);
console.log(mode, "OK:", SITE_ROUTES.length, "pages, headers, robots, sitemap and 404", live ? "HTTP" : "artifact");
