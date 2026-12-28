import { preflight, type PreflightResult } from "../lib/feed/preflight";

// A single request per worker. Termination cancels the job and releases its file.
self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  const result: PreflightResult = await preflight(data);
  self.postMessage(result);
};
