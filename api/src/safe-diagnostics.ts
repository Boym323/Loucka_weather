/** Internal diagnostics accept only fixed categories, never exception or request text. */
type Category='http_5xx'|'archive_poll_failed'|'archive_poll_recovered';
type Entry={last:number;total:number;suppressed:number};
export class SafeDiagnostics{
 private readonly entries=new Map<Category,Entry>();
 constructor(private readonly enabled:boolean,private readonly clock:()=>number=()=>performance.now(),
  private readonly sink:(line:string)=>void=line=>console.warn(line),private readonly intervalMs=60000){}
 record(category:Category):void{
  if(!this.enabled)return;
  // Runtime allowlist also protects callers outside TypeScript.
  if(!['http_5xx','archive_poll_failed','archive_poll_recovered'].includes(category))return;
  const now=this.clock(),entry=this.entries.get(category)??{last:-Infinity,total:0,suppressed:0};
  entry.total++;
  if(now-entry.last>=this.intervalMs){
   const line=JSON.stringify({event:'weather_api_diagnostic',category,total:entry.total,suppressed:entry.suppressed});
   try{this.sink(line);}catch{/* Diagnostics must not interrupt serving weather. */}
   entry.last=now;entry.suppressed=0;
  }else entry.suppressed++;
  this.entries.set(category,entry);
 }
}
export const createSafeDiagnostics=()=>new SafeDiagnostics(process.env.WEATHER_API_DIAGNOSTICS==='YES');
