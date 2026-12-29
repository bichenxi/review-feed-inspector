import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/site-config";

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy",
  description:
    "How Review Feed Inspector processes feeds locally in your browser, protects CSV exports with apostrophe escaping, and clears all memory on reset.",
  path: "/privacy/",
});

export default function Privacy() {
  return (
    <article className="max-w-2xl space-y-6 leading-relaxed [overflow-wrap:anywhere]">
      <h1 className="text-4xl font-bold tracking-tight">Privacy</h1>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Browser-only comparison</h2>
        <p>
          All file reading, parsing, indexing, and identifier comparison run inside dedicated Web
          Workers in your browser. The tool never uploads your product or review feeds to a server,
          never uses a server to parse or compare feeds, never fetches URLs found inside your files,
          and never modifies your original files.
        </p>
        <p>
          During parsing of Google Product Reviews XML, reviewer metadata and review body text are
          discarded immediately in the Worker and are never stored in memory arrays, UI previews,
          error messages, or exported reports. Any sensitive query parameters (such as tokens or
          emails) on product URLs are redacted before display or export.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">CSV export &amp; formula protection</h2>
        <p>
          Diagnostic CSV downloads are generated on demand inside your browser only when you click{" "}
          <strong>Download CSV</strong>. The app creates a temporary Blob URL, triggers the{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            review-feed-audit.csv
          </code>{" "}
          download, and immediately releases the object URL with{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">
            URL.revokeObjectURL
          </code>
          .
        </p>
        <p>
          To protect spreadsheet applications from formula injection and numeric coercion, every
          exported CSV scalar cell starting with formula characters ({"="}, {"+"}, {"-"}, {"@"},
          tab, or newline), leading zeros, or 12+ digits is prefixed with a leading apostrophe (
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">&apos;</code>)
          text guard.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Clearing, storage &amp; analytics</h2>
        <p>
          Review Feed Inspector stores nothing in{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">localStorage</code>,{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">sessionStorage</code>,{" "}
          cookies, or{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm">IndexedDB</code>.
          Clearing a file slot, running <strong>Reset all</strong>, cancelling an active check, or
          closing the tab terminates the active Web Workers and drops all in-memory references.
          Built-in sample feeds are synthetic and isolated from local file state.
        </p>
        <p>
          Optional anonymous feature-use counts are off by default and disabled when your browser signals Global Privacy Control. If you opt in, fixed action and source categories (your files, sample, or test) may be sent to a same-site endpoint and counted daily in our shared anonymous statistics database. No raw errors, file data, names, identifiers, URLs, account information, or cookies are sent. Consent stays only in page memory; turning it off or reloading stops future requests. Download events mean a local download was requested, not that the file was saved. No third-party tracking tags are introduced by this feature. Your browser requests static HTML, CSS, and JavaScript assets from the hosting provider,
          which may retain standard HTTP access logs according to its infrastructure configuration.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Independence</h2>
        <p>
          Review Feed Inspector is an independent diagnostic tool and has no affiliation with
          Google, Merchant Center, or any review aggregation platform. Local match results are
          structural and deterministic diagnostics only and do not guarantee Google Shopping review
          ingestion or star-rating display.
        </p>
      </section>

      <div className="pt-2">
        <Link className="inline-block font-semibold text-accent underline" href="/" prefetch={false}>
          Back to files
        </Link>
      </div>
    </article>
  );
}
