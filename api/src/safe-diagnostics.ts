/** Internal diagnostics accept only fixed categories, never exception or request text. */
const categories=['http_5xx','archive_poll_failed','archive_poll_recovered','archive_poll_ok',
 'gateway_poll_failed','gateway_poll_recovered','gateway_poll_ok','revision_marker_failed','revision_marker_recovered','revision_marker_ok'] as const;
type Category=typeof categories[number];
type Entry={last:number;total:number;suppressed:number};
export class SafeDiagnostics{
 private readonly entries=new Map<Category,Entry>();
 private http={last:-Infinity,count:0,ok:0,clientError:0,serverError:0,other:0,sumMs:0,maxMs:0};
 constructor(private readonly enabled:boolean,private readonly clock:()=>number=()=>performance.now(),
  private readonly sink:(line:string)=>void=line=>console.warn(line),private readonly intervalMs=60000){}
 record(category:Category):void{
  if(!this.enabled)return;
  // Runtime allowlist also protects callers outside TypeScript.
  if(!categories.includes(category))return;
  const now=this.clock(),entry=this.entries.get(category)??{last:-Infinity,total:0,suppressed:0};
  entry.total++;
  if(now-entry.last>=this.intervalMs){
   const line=JSON.stringify({event:'weather_api_diagnostic',category,total:entry.total,suppressed:entry.suppressed});
   try{this.sink(line);}catch{/* Diagnostics must not interrupt serving weather. */}
   entry.last=now;entry.suppressed=0;
  }else entry.suppressed++;
  this.entries.set(category,entry);
 }
 /** Aggregate only fixed status classes and numeric latency; no URLs, IDs or request data. */
 observeHttp(status:number,elapsedMs:number,subscribers:number):void{
  if(!this.enabled||!Number.isFinite(elapsedMs)||elapsedMs<0||!Number.isSafeInteger(status))return;
  const now=this.clock(),h=this.http;
  h.count++;h.sumMs+=elapsedMs;h.maxMs=Math.max(h.maxMs,elapsedMs);
  if(status>=500)h.serverError++;else if(status>=400)h.clientError++;
  else if(status>=200&&status<400)h.ok++;else h.other++;
  if(now-h.last<this.intervalMs)return;
  const round=(n:number)=>Math.round(n*100)/100;
  const line=JSON.stringify({event:'weather_api_http_window',count:h.count,ok:h.ok,clientError:h.clientError,
   serverError:h.serverError,other:h.other,meanMs:round(h.sumMs/h.count),maxMs:round(h.maxMs),
   sseSubscribers:Number.isSafeInteger(subscribers)&&subscribers>=0?subscribers:0});
  try{this.sink(line);}catch{/* Observability cannot interrupt requests. */}
  this.http={last:now,count:0,ok:0,clientError:0,serverError:0,other:0,sumMs:0,maxMs:0};
 }
}
export const createSafeDiagnostics=()=>new SafeDiagnostics(process.env.WEATHER_API_DIAGNOSTICS==='YES');
