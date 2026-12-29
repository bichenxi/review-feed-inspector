export const METRICS_ORIGIN = "https://rfi.xianguangai.com";
export const sources = ["real", "demo", "test"] as const;
export const events = ["tool_open", "input_ready", "audit_start", "audit_complete", "audit_rejected", "report_download", "repeat_audit"] as const;
export type Source = typeof sources[number];
export type Event = typeof events[number];
export type Metric = { source: Source; event: Event };
export function validMetric(v: unknown): v is Metric {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const x = v as Record<string, unknown>;
  return Object.keys(x).sort().join(",") === "event,source" &&
    sources.includes(x.source as Source) && events.includes(x.event as Event);
}
export function canMeasure(origin = typeof location === "undefined" ? "" : location.origin, gpc = typeof navigator !== "undefined" && (navigator as Navigator & {globalPrivacyControl?: boolean}).globalPrivacyControl === true) {
  return origin === METRICS_ORIGIN && !gpc;
}
export function metricSource(demo: boolean): Source {
  return typeof location !== "undefined" && new URLSearchParams(location.search).get("metrics_qa") === "1" ? "test" : demo ? "demo" : "real";
}
export function sendMetric(metric: Metric) {
  if (!canMeasure() || !validMetric(metric)) return;
  try {
    void fetch("/api/metrics", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(metric), credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",keepalive:true}).catch(()=>{});
  } catch { /* optional; never affects auditing */ }
}
type Run = { epoch: number; source: Source; sent: Set<Event> };
export function createTracker(transport: (m: Metric)=>void = sendMetric) {
  let enabled=false, epoch=0, input: Run | undefined, current: Run | undefined;
  const opened=new Set<Source>(), started=new Set<Source>();
  function setEnabled(value:boolean) {
    enabled=value; epoch++; input=undefined; current=undefined;
    opened.clear(); started.clear();
  }
  function emit(run:Run|undefined,event:Event) {
    if(!enabled || !run || run.epoch!==epoch || run.sent.has(event)) return;
    run.sent.add(event);
    try {transport({source:run.source,event});} catch { /* no retry */ }
  }
  function make(source:Source): Run | undefined {
    return enabled ? {epoch,source,sent:new Set<Event>()} : undefined;
  }
  function open(run:Run|undefined) {
    if(!run || opened.has(run.source)) return;
    opened.add(run.source); emit(run,"tool_open");
  }
  function beginInput(source:Source) {input=make(source);open(input);}
  function inputReady() {emit(input,"input_ready");}
  function clearInput() {input=undefined;current=undefined;}
  function invalidateRun(){current=undefined;}
  function beginRun(source:Source) {
    current=make(source);
    if(current) {
      open(current);
      if(started.has(source)) emit(current,"repeat_audit");
      started.add(source);emit(current,"audit_start");
    }
    return current;
  }
  function outcome(run:Run|undefined,event:"audit_complete"|"audit_rejected"|"report_download") {
    if(!run || current!==run) return;
    if(event==="report_download" && !run.sent.has("audit_complete")) return;
    if((event==="audit_complete"||event==="audit_rejected") && (run.sent.has("audit_complete")||run.sent.has("audit_rejected"))) return;
    emit(run,event);
  }
  return {setEnabled,beginInput,inputReady,clearInput,invalidateRun,beginRun,outcome};
}
