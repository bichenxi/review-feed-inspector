import {
  downloadAuditCsv,
  prepareSlot,
  queryAuditSession,
  runAuditSession,
  type AuditSession,
  type WorkerRequest,
  type WorkerResponse,
} from "../lib/feed/worker-session";

let cachedSession: AuditSession | null = null;

function postReply(reply: WorkerResponse): void {
  self.postMessage(reply);
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const requestId = data.requestId;

  try {
    switch (data.type) {
      case "prepare": {
        const result = await prepareSlot(data.slot, data.file, data.mode);
        postReply({
          type: "prepared",
          requestId,
          ...result,
        });
        return;
      }
      case "run": {
        cachedSession = null;
        const result = runAuditSession({
          product: data.product,
          reviews: data.reviews,
          scope: data.scope,
          pageSize: data.pageSize,
        });
        cachedSession = result.session ?? null;
        const { session: _omitSession, ...publicResult } = result;
        void _omitSession;
        postReply({
          type: "result",
          requestId,
          ...publicResult,
        });
        return;
      }
      case "query": {
        if (!cachedSession) {
          postReply({
            type: "error",
            requestId,
            code: "READ_FAILED",
          });
          return;
        }
        const queryResult = queryAuditSession(cachedSession, data.query);
        postReply({
          type: "queried",
          requestId,
          ...queryResult,
        });
        return;
      }
      case "download": {
        if (!cachedSession) {
          postReply({
            type: "error",
            requestId,
            code: "READ_FAILED",
          });
          return;
        }
        const blob = downloadAuditCsv(cachedSession);
        postReply({
          type: "downloadReady",
          requestId,
          blob,
        });
        return;
      }
    }
  } catch {
    postReply({
      type: "error",
      requestId,
      code: "READ_FAILED",
    });
  }
};
