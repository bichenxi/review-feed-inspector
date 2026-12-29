import { METRICS_ORIGIN, validMetric } from "../../lib/metrics";
type Service = {fetch(request: Request): Promise<Response>};
type Env = {BGM_METRICS?: Service};
const respond = (status:number) => new Response(null,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"}});
export function createHandler(now=Date.now) {
  let minute=-1,writes=0;
  return async function handle(request:Request,env:Env) {
    const url=new URL(request.url);
    if(url.pathname!=="/api/metrics" || request.method!=="POST")return respond(404);
    if(url.origin!==METRICS_ORIGIN || url.search || request.headers.get("origin")!==METRICS_ORIGIN || (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site")!=="same-origin") || request.headers.get("sec-gpc")==="1")return respond(403);
    if(request.headers.has("cookie")||request.headers.has("authorization"))return respond(400);
    if(request.headers.get("content-type")!=="application/json")return respond(415);
    if(!request.body || Number(request.headers.get("content-length"))>128)return respond(413);
    const reader=request.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
    let raw="",bytes=0,value:unknown;
    try {
      while(true){const {value:chunk,done}=await reader.read();if(done)break;bytes+=chunk.byteLength;if(bytes>128){await reader.cancel();return respond(413)}raw+=decoder.decode(chunk,{stream:true});}
      value=JSON.parse(raw+decoder.decode());
    }catch{return respond(400)}
    if(!validMetric(value))return respond(400);
    if(!env.BGM_METRICS)return respond(503);
    const t=Math.floor(now()/60000);if(t!==minute){minute=t;writes=0}if(writes>=120)return respond(429);writes++;
    try {
      const upstream=await env.BGM_METRICS.fetch(new Request("https://bgm.internal/v1/event",{method:"POST",redirect:"manual",headers:{"Content-Type":"application/json"},body:JSON.stringify({project:"rfi",environment:"production",source:value.source,event:value.event})}));
      return respond(upstream.status===204?204:upstream.status===400?400:503);
    }catch{return respond(503)}
  };
}
const handler=createHandler();
export const onRequest=({request,env}:{request:Request;env:Env})=>handler(request,env);
