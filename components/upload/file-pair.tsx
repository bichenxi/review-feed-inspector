"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { errors, type PreflightResult } from "@/lib/feed/preflight";

const slots = {
  product: { title: "Product feed", formats: "RSS XML, CSV or TSV", accept: ".xml,.csv,.tsv" },
  reviews: { title: "Product reviews XML", formats: "Google XML 2.5 or 2.4", accept: ".xml" },
};
type Slot = keyof typeof slots;
type Check = { file: Blob; result?: PreflightResult };
type Pair = Partial<Record<Slot, Check>>;

// Keep controls disabled in exported HTML until React can handle input.
const subscribe = () => () => {};

export default function FilePair({ samples }: { samples: Record<Slot, string> }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const [pair, setPair] = useState<Pair>({});
  const [demo, setDemo] = useState(false);
  const workers = useRef<Partial<Record<Slot, Worker>>>({});

  useEffect(() => {
    const active = workers.current;
    return () => Object.values(active).forEach(worker => worker.terminate());
  }, []);

  function clear(slot: Slot) {
    workers.current[slot]?.terminate();
    delete workers.current[slot];
    setPair(current => ({ ...current, [slot]: undefined }));
  }

  function reset() {
    clear("product");
    clear("reviews");
    setDemo(false);
  }

  function check(slot: Slot, file: Blob) {
    clear(slot);
    setPair(current => ({ ...current, [slot]: { file } }));
    try {
      const worker = new Worker(new URL("../../workers/audit.worker.ts", import.meta.url));
      workers.current[slot] = worker;
      function finish(result: PreflightResult) {
        if (workers.current[slot] !== worker) return;
        clear(slot);
        setPair(current => ({ ...current, [slot]: { file, result } }));
      }
      worker.onmessage = ({ data }: MessageEvent<PreflightResult>) => finish(data);
      worker.onerror = worker.onmessageerror = () => finish({ ok: false, code: "READ_FAILED" });
      worker.postMessage(file);
    } catch {
      clear(slot);
      setPair(current => ({ ...current, [slot]: { file, result: { ok: false, code: "READ_FAILED" } } }));
    }
  }

  function choose(slot: Slot, file?: File) {
    if (!ready || !file) return;
    if (demo) reset();
    check(slot, file.slice());
  }

  function trySamples() {
    setDemo(true);
    check("product", new Blob([samples.product]));
    check("reviews", new Blob([samples.reviews]));
  }

  return (
    <section aria-label="File checks" className="mt-9">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{demo ? "Sample files" : "Your files"}</h2>
        <div className="flex gap-5 text-sm font-semibold text-accent">
          {(pair.product || pair.reviews) && <button onClick={reset}>Reset all</button>}
          {!demo && <button disabled={!ready} onClick={trySamples} className="hover:underline">Try sample files</button>}
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {(["product", "reviews"] as const).map((slot, index) => {
          const { title, formats, accept } = slots[slot];
          const current = pair[slot];
          const result = current?.result;
          return (
            <section key={slot} aria-label={title}
              className="rounded-2xl border border-line bg-white p-5 shadow-xs sm:p-6">
              <h3 className="mb-4 flex items-center gap-3 font-semibold">
                <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-muted">0{index + 1}</span>
                {title}
              </h3>
              <div
                onDragOver={event => event.preventDefault()}
                onDrop={event => {
                  event.preventDefault();
                  choose(slot, event.dataTransfer.files[0]);
                }}
                className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center focus-within:border-accent">
                {current ? (
                  <>
                    <p role="status" className={!result ? "text-muted" : result.ok ? "font-semibold text-accent" : "text-red-800"}>
                      {!result ? "Checking…" : result.ok ? "File precheck passed" : errors[result.code]}
                    </p>
                    <button onClick={() => demo ? reset() : clear(slot)} className="text-sm font-semibold underline">
                      {demo ? "Clear samples" : result ? "Clear file" : "Cancel"}
                    </button>
                  </>
                ) : (
                  <>
                    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>
                    </svg>
                    <p className="text-sm text-muted">Drop {formats} here</p>
                    <label className="relative cursor-pointer rounded-lg bg-ink px-5 py-2.5 text-sm font-semibold text-white focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-4 hover:bg-slate-700">
                      Choose file
                      <input disabled={!ready} type="file" className="sr-only" accept={accept} aria-label={title}
                        onChange={event => choose(slot, event.target.files?.[0])} />
                    </label>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-5 text-center text-sm leading-6 text-muted">
        Files stay in your browser. No uploads or sign-in. Up to 20 MB per file.
      </p>
    </section>
  );
}
