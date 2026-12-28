import type { Metadata } from "next";

export interface SiteConfig {
  isProduction: boolean;
  indexable: boolean;
  origin: string | null;
}

export const SITE_ROUTES = [
  "/",
  "/privacy/",
  "/guides/product-review-id-mismatch/",
  "/guides/google-product-review-feed-2-5/",
  "/guides/missing-product-id/",
] as const;

const SECURITY_HEADERS = [
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: no-referrer",
  "  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
] as const;

function isDisallowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower === "127.0.0.1" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower === "pages.dev" ||
    lower.endsWith(".pages.dev")
  ) {
    return true;
  }
  return false;
}

function parseValidProductionOrigin(rawOrigin: string | undefined): string | null {
  if (!rawOrigin) return null;
  const trimmed = rawOrigin.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!parsed.hostname || isDisallowedHost(parsed.hostname)) return null;
  if (parsed.pathname !== "/" && parsed.pathname !== "") return null;
  if (parsed.search !== "" || parsed.hash !== "") return null;

  return parsed.origin;
}

export function getSiteConfig(
  env: Record<string, string | undefined> = process.env
): SiteConfig {
  const modeIsProd = env.NEXT_PUBLIC_SITE_MODE === "production" &&
    (!env.CF_PAGES_BRANCH || env.CF_PAGES_BRANCH === "main");
  if (!modeIsProd) {
    return {
      isProduction: false,
      indexable: false,
      origin: null,
    };
  }

  const origin = parseValidProductionOrigin(env.NEXT_PUBLIC_SITE_ORIGIN);
  if (!origin) {
    return {
      isProduction: false,
      indexable: false,
      origin: null,
    };
  }

  return {
    isProduction: true,
    indexable: true,
    origin,
  };
}

export function normalizeTrailingSlashPath(path: string): string {
  const withLeading = path.startsWith("/") ? path : `/${path}`;
  if (withLeading === "/") return "/";
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

export function canonicalUrl(path: string, config: SiteConfig): string | null {
  if (!config.indexable || !config.origin) {
    return null;
  }
  return `${config.origin}${normalizeTrailingSlashPath(path)}`;
}

export function buildHeadersContent(isIndexable: boolean): string {
  const lines: string[] = ["/*"];
  if (!isIndexable) {
    lines.push("  X-Robots-Tag: noindex, nofollow");
  }
  lines.push(...SECURITY_HEADERS);
  return `${lines.join("\n")}\n`;
}

export function buildPageMetadata(input: {
  title: string;
  description: string;
  path: string;
  useAbsoluteTitle?: boolean;
}): Metadata {
  const config = getSiteConfig();
  const canonical = canonicalUrl(input.path, config);
  return {
    title: input.useAbsoluteTitle ? { absolute: input.title } : input.title,
    description: input.description,
    robots: { index: config.indexable, follow: config.indexable },
    ...(canonical ? { alternates: { canonical } } : {}),
  };
}
