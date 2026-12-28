import { readFileSync } from "node:fs";
import FilePair from "@/components/upload/file-pair";

export default function Home() {
  // Build-time only. Do not fetch examples after the user selects a file.
  const samples = {
    product: readFileSync("fixtures/synthetic/products.xml", "utf8"),
    reviews: readFileSync("fixtures/synthetic/reviews.xml", "utf8"),
  };

  return (
    <>
      <p className="mb-4 text-xs font-bold uppercase tracking-[0.15em] text-accent">
        Development preview
      </p>
      <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">
        Google Shopping Product Review Feed Matcher
      </h1>
      <p className="mt-5 max-w-2xl leading-relaxed text-muted sm:text-lg">
        This preview checks file size, UTF-8 encoding and unsafe XML declarations.
        Feed validation, ID matching and reports are still in development.
      </p>
      <FilePair samples={samples} />
    </>
  );
}
