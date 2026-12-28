import type { MetadataRoute } from "next";
import { canonicalUrl, getSiteConfig, SITE_ROUTES } from "@/lib/site-config";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const config = getSiteConfig();
  if (!config.indexable || !config.origin) {
    return [];
  }
  return SITE_ROUTES.map((route) => ({
    url: canonicalUrl(route, config)!,
  }));
}
