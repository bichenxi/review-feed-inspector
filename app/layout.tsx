import type { Metadata } from "next";
import Link from "next/link";
import { getSiteConfig } from "@/lib/site-config";
import "./globals.css";

const siteConfig = getSiteConfig();

export const metadata: Metadata = {
  ...(siteConfig.indexable && siteConfig.origin
    ? { metadataBase: new URL(siteConfig.origin) }
    : {}),
  title: {
    default: "Google Shopping Product Review Feed Matcher | Review Feed Inspector",
    template: "%s | Review Feed Inspector",
  },
  description:
    "Compare two local feed files in your browser to find mismatched Offer IDs, GTINs, and variants for Google Shopping.",
  robots: {
    index: siteConfig.indexable,
    follow: siteConfig.indexable,
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <header className="border-b border-line bg-white">
          <nav
            aria-label="Primary navigation"
            className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-10"
          >
            <Link href="/" prefetch={false} className="flex items-center gap-2.5 font-bold tracking-tight sm:text-lg">
              <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="9" fill="currentColor" />
                <path d="M8 9h16M8 16h8M8 23h5" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
                <path d="m17 21 3 3 5-8" fill="none" stroke="#66e0c1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Review Feed Inspector
            </Link>
            <div className="flex flex-wrap items-center gap-4 text-sm font-medium">
              <Link href="/guides/product-review-id-mismatch/" prefetch={false} className="hover:underline">
                Guides
              </Link>
              <Link href="/privacy/" prefetch={false} className="hover:underline">
                Privacy
              </Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:px-10 sm:py-16">
          {children}
        </main>
        <footer className="border-t border-line bg-white px-5 py-8 text-xs text-muted">
          <div className="mx-auto flex max-w-5xl flex-col items-center gap-4 text-center">
            <nav aria-label="Diagnostic guides" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
              <Link href="/guides/product-review-id-mismatch/" prefetch={false} className="font-medium text-ink hover:underline">
                ID &amp; Variant Mismatch Guide
              </Link>
              <Link href="/guides/google-product-review-feed-2-5/" prefetch={false} className="font-medium text-ink hover:underline">
                Product Review Feed 2.5 Guide
              </Link>
              <Link href="/guides/missing-product-id/" prefetch={false} className="font-medium text-ink hover:underline">
                Missing or Invalid product_id Guide
              </Link>
            </nav>
            <p>Independent tool. No affiliation with Google or any review platform.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
