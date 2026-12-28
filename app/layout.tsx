import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Google Shopping Product Review Feed Matcher | Review Feed Inspector",
    template: "%s | Review Feed Inspector",
  },
  description: "Check local files before comparing product and review identifiers for Google Shopping.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <header className="border-b border-line bg-white">
          <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-10">
            <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight sm:text-lg">
              <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="9" fill="currentColor" />
                <path d="M8 9h16M8 16h8M8 23h5" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
                <path d="m17 21 3 3 5-8" fill="none" stroke="#66e0c1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Review Feed Inspector
            </Link>
            <Link href="/privacy/" className="text-sm font-medium hover:underline">Privacy</Link>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:px-10 sm:py-16">
          {children}
        </main>
        <footer className="px-5 py-6 text-center text-xs text-muted">
          Independent tool. No affiliation with Google or any review platform.
        </footer>
      </body>
    </html>
  );
}
