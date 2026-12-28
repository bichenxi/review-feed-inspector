import { readFileSync } from "node:fs";
import type { Metadata } from "next";
import FilePair from "@/components/upload/file-pair";
import { buildPageMetadata } from "@/lib/site-config";

export const metadata: Metadata = buildPageMetadata({
  title: "Google Shopping Product Review Feed Matcher | Review Feed Inspector",
  description:
    "Compare a Google Shopping product feed against a Google Product Reviews XML 2.5 feed locally in your browser to diagnose Offer ID, GTIN, Brand+MPN, and variant mismatches.",
  path: "/",
  useAbsoluteTitle: true,
});

export default function Home() {
  // Build-time only. Do not fetch examples after the user selects a file.
  const samples = {
    product: readFileSync("fixtures/synthetic/products.xml", "utf8"),
    reviews: readFileSync("fixtures/synthetic/reviews.xml", "utf8"),
  };

  return (
    <>
      <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">
        Google Shopping Product Review Feed Matcher
      </h1>
      <p className="mt-5 max-w-2xl leading-relaxed text-muted sm:text-lg">
        Compare two files locally to find mismatched Offer IDs, GTINs and variants.
      </p>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Structural checks only. Full XSD validation is not included.
      </p>
      <FilePair samples={samples} />
    </>
  );
}
