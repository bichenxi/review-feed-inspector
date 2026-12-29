import { describe, it, expect } from "vitest";
import { createTracker, canMeasure, validMetric, type Metric } from "../../lib/metrics";
import { createHandler } from "../../functions/api/metrics";
const host="https://rfi.xianguangai.com";
describe("anonymous RFI metrics",()=>{
  it("is production-only, respects GPC and rejects extra fields",()=>{
    expect(canMeasure(host,false)).toBe(true);
    expect(canMeasure(host,true)).toBe(false);
    expect(canMeasure("https://rfi.pages.dev",false)).toBe(false);
    expect(validMetric({source:"real",event:"audit_complete",filename:"private.xml"})).toBe(false);
  });
  it("default off, separates source, dedupes, revokes, counts first local download and repeat",()=>{
    const events:Metric[]=[];const t=createTracker(x=>events.push(x));
    t.beginInput("real");t.inputReady();t.outcome(t.beginRun("real"),"audit_complete");
    expect(events).toEqual([]);
    t.setEnabled(true);t.beginInput("demo");t.inputReady();t.inputReady();
    const sample=t.beginRun("demo");
    t.outcome(sample,"report_download");t.outcome(sample,"audit_complete");t.outcome(sample,"audit_complete");
    t.outcome(sample,"report_download");t.outcome(sample,"report_download");
    const repeat=t.beginRun("demo");t.outcome(repeat,"audit_rejected");
    t.setEnabled(false);t.outcome(repeat,"report_download");
    t.setEnabled(true);t.beginInput("test");t.inputReady();t.outcome(t.beginRun("test"),"audit_complete");
    expect(events).toEqual([
      {source:"demo",event:"tool_open"},{source:"demo",event:"input_ready"},{source:"demo",event:"audit_start"},
      {source:"demo",event:"audit_complete"},{source:"demo",event:"report_download"},{source:"demo",event:"repeat_audit"},
      {source:"demo",event:"audit_start"},{source:"demo",event:"audit_rejected"},
      {source:"test",event:"tool_open"},{source:"test",event:"input_ready"},{source:"test",event:"audit_start"},{source:"test",event:"audit_complete"},
    ]);
  });
  it("proxy forwards exactly fixed fields, fail closed, no headers or private identifiers",async()=>{
    const seen:unknown[]=[];const handle=createHandler(()=>0);
    const env={BGM_METRICS:{fetch:async(r:Request)=>{
      expect(r.url).toBe("https://bgm.internal/v1/event");
      expect(r.redirect).toBe("manual");expect([...r.headers]).toEqual([["content-type","application/json"]]);
      seen.push(await r.json());return new Response(null,{status:204});
    }}};
    const req=(body=JSON.stringify({source:"real",event:"audit_start"}), origin=host,url=host+"/api/metrics",extra:Record<string,string>={})=>new Request(url,{method:"POST",headers:{origin,"content-type":"application/json",...extra},body});
    expect((await handle(req(),env)).status).toBe(204);
    expect(seen).toEqual([{project:"rfi",environment:"production",source:"real",event:"audit_start"}]);
    for (const raw of ['{}','{"source":"demo","event":"audit_start","file":"secret"}','{"source":"real","event":"unknown"}','{"source":"real","event":"report_download","project":"csm"}'])
      expect((await handle(req(raw),env)).status).toBe(400);
    expect((await handle(req(undefined,"https://other.example"),env)).status).toBe(403);
    expect((await handle(req(undefined,host,"https://preview.pages.dev/api/metrics"),env)).status).toBe(403);
    expect((await handle(req(undefined,host,host+"/api/metrics",{cookie:"p=1"}),env)).status).toBe(400);
    expect((await handle(req(undefined,host,host+"/api/metrics",{"sec-gpc":"1"}),env)).status).toBe(403);
    expect((await handle(req(undefined,host,host+"/api/metrics",{"sec-fetch-site":"cross-site"}),env)).status).toBe(403);
    expect((await handle(req("x".repeat(129)),env)).status).toBe(413);
    expect((await handle(new Request(host+"/api/metrics"),env)).status).toBe(404);
    expect((await handle(req(),{})).status).toBe(503);
    expect((await handle(req(),{BGM_METRICS:{fetch:async()=>new Response(null,{status:302})}})).status).toBe(503);
    expect((await handle(req(),{BGM_METRICS:{fetch:async()=>{throw Error("unavailable")}}})).status).toBe(503);
    expect(seen).toHaveLength(1);
  });
});
