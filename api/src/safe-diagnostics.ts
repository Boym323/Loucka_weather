/** Internal diagnostics accept only fixed categories, never exception or request text. */
const categories=['http_5xx','archive_poll_failed','archive_poll_recovered','archive_poll_ok',
 'gateway_poll_failed','gateway_poll_recovered','gateway_poll_ok','revision_marker_failed','revision_marker_recovered','revision_marker_ok',
 'climate_cache_hit','climate_cache_miss','climate_cache_join','climate_cache_reject','climate_cache_stale','climate_cache_failed'] as const;
type Category=typeof categories[number];
export type ClimateCacheEvent=Extract<Category,`climate_cache_${string}`>;
type BulkSample={outcome:'ok'|'failed'|'rejected';waitMs:number;elapsedMs:number;bulkRunning:number;bulkQueued:number;poolActive:number;poolQueued:number};
type Entry={last:number;total:number;suppressed:number};
export class SafeDiagnostics{
 private readonly entries=new Map<Category,Entry>();
 private http={last:-Infinity,count:0,ok:0,clientError:0,serverError:0,other:0,sumMs:0,maxMs:0};
 private bulk={last:-Infinity,count:0,ok:0,failed:0,rejected:0,waitSum:0,elapsedSum:0,maxWaitMs:0,maxElapsedMs:0,maxBulkQueued:0,maxPoolActive:0,maxPoolQueued:0};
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
 observeBulk(s:BulkSample):void{
  if(!this.enabled||!['ok','failed','rejected'].includes(s.outcome)||
   ![s.waitMs,s.elapsedMs,s.bulkRunning,s.bulkQueued,s.poolActive,s.poolQueued].every(n=>Number.isFinite(n)&&n>=0))return;
  const now=this.clock(),b=this.bulk;
  b.count++;b[s.outcome]++;b.waitSum+=s.waitMs;b.elapsedSum+=s.elapsedMs;
  b.maxWaitMs=Math.max(b.maxWaitMs,s.waitMs);b.maxElapsedMs=Math.max(b.maxElapsedMs,s.elapsedMs);
  b.maxBulkQueued=Math.max(b.maxBulkQueued,s.bulkQueued);b.maxPoolActive=Math.max(b.maxPoolActive,s.poolActive);
  b.maxPoolQueued=Math.max(b.maxPoolQueued,s.poolQueued);
  if(now-b.last<this.intervalMs)return;
  const round=(n:number)=>Math.round(n*100)/100;
  const line=JSON.stringify({event:'weather_api_bulk_window',count:b.count,ok:b.ok,failed:b.failed,rejected:b.rejected,
   meanWaitMs:round(b.waitSum/b.count),meanElapsedMs:round(b.elapsedSum/b.count),maxWaitMs:round(b.maxWaitMs),
   maxElapsedMs:round(b.maxElapsedMs),maxBulkQueued:b.maxBulkQueued,maxPoolActive:b.maxPoolActive,maxPoolQueued:b.maxPoolQueued,
   bulkRunning:s.bulkRunning,bulkQueued:s.bulkQueued,poolActive:s.poolActive,poolQueued:s.poolQueued});
  try{this.sink(line);}catch{/* Observability cannot interrupt requests. */}
  this.bulk={last:now,count:0,ok:0,failed:0,rejected:0,waitSum:0,elapsedSum:0,maxWaitMs:0,maxElapsedMs:0,maxBulkQueued:0,maxPoolActive:0,maxPoolQueued:0};
 }
}
export const createSafeDiagnostics=()=>new SafeDiagnostics(process.env.WEATHER_API_DIAGNOSTICS==='YES');
