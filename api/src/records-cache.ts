/** A bounded in-process cache for completed local calendar days.
 * Dedupe concurrent cold refreshes; serve the last verified response only
 * within its own calendar day and within the bounded stale window.
 * No background timer, DB writes or publication approvals.
 */
import type {ClimateCacheEvent} from './safe-diagnostics.js';
export class DayScopedCache<T> {
 private cached:{key:string;at:number;value:T}|null=null;
 private readonly pending=new Map<string,Promise<T>>();
 private newestRequestedKey:string|null=null;
 constructor(private readonly ttlMs:number,private readonly maxStaleMs:number,
  private readonly completionClock?:()=>number,private readonly maxPending=2,
  private readonly report:(event:ClimateCacheEvent)=>void=()=>{}){
  if(!(ttlMs>0&&maxStaleMs>=ttlMs)||!Number.isSafeInteger(maxPending)||maxPending<1)throw new Error('Invalid cache limits');
 }
 get(key:string,nowMs:number,load:()=>Promise<T>):Promise<T>{
  const cached=this.cached;
  const age=cached?.key===key?nowMs-cached.at:Infinity;
  if(cached?.key===key&&age>=0&&age<this.ttlMs){this.report('climate_cache_hit');this.newestRequestedKey=key;return Promise.resolve(cached.value);}
  let work=this.pending.get(key);
  if(!work&&this.pending.size>=this.maxPending){
   // Do not queue or evict in-flight work across rapidly changing revisions.
   if(cached?.key===key&&age>=0&&age<=this.maxStaleMs){this.report('climate_cache_stale');return Promise.resolve(cached.value);}
   this.report('climate_cache_reject');return Promise.reject(Error('Records refresh capacity exhausted'));
  }
  this.newestRequestedKey=key;
  if(!work){
   this.report('climate_cache_miss');
   work=Promise.resolve().then(load).then(value=>{
    // A slow refresh for yesterday may never replace today's response.
    if(this.newestRequestedKey===key)this.cached={key,at:this.completionClock?.()??nowMs,value};
    return value;
   }).catch(error=>{this.report('climate_cache_failed');throw error;}).finally(()=>{
    if(this.pending.get(key)===work)this.pending.delete(key);
   });
   this.pending.set(key,work);
  }else this.report('climate_cache_join');
  if(cached?.key===key&&age>=this.ttlMs&&age<=this.maxStaleMs){
   // A background error cannot become an unhandled promise rejection.
   this.report('climate_cache_stale');void work.catch(()=>{});
   return Promise.resolve(cached.value);
  }
  return work;
 }
}
