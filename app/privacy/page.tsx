import Link from "next/link";

export const metadata = {
  title: "Privacy",
  description: "How the file preview works in your browser and what happens when you clear a file.",
};

export default function Privacy() {
  return (
    <article className="max-w-2xl space-y-5 leading-relaxed">
      <h1 className="text-4xl font-bold tracking-tight">Privacy</h1>
      <p>File checks run in a worker in your browser. The tool does not upload files, open links inside them, change the originals or save a copy in browser storage.</p>
      <p>Clearing a file, resetting the tool or leaving the page stops active checks and releases the tool’s references to the files. The samples are fictional.</p>
      <p>This preview includes no application analytics. Your browser requests the site’s static assets from the host, which may keep standard web access logs.</p>
      <Link className="inline-block font-semibold text-accent underline" href="/">Back to files</Link>
    </article>
  );
}
