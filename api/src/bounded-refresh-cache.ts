/** Bounded single-flight cache; never evict pending work, and start TTL on completion. */
import type {ClimateCacheEvent} from './safe-diagnostics.js';
type Entry<T>={promise:Promise<T>;expires:number;pending:boolean};
export class BoundedRefreshCache<T>{
 private readonly entries=new Map<string,Entry<T>>();
 constructor(private readonly capacity:number,private readonly ttlMs:number,private readonly now:()=>number=()=>performance.now(),
  private readonly report:(event:ClimateCacheEvent)=>void=()=>{}){
  if(!Number.isSafeInteger(capacity)||capacity<1||!Number.isFinite(ttlMs)||ttlMs<=0)throw Error('Invalid cache configuration');
 }
 get(key:string,load:()=>Promise<T>):Promise<T>{
  const old=this.entries.get(key);
  if(old&&(old.pending||old.expires>this.now())){
   this.report(old.pending?'climate_cache_join':'climate_cache_hit');
   this.entries.delete(key);this.entries.set(key,old);
   return old.promise;
  }
  if(old)this.entries.delete(key);
  if(this.entries.size>=this.capacity){
   for(const [candidate,entry] of this.entries){
    if(!entry.pending){this.entries.delete(candidate);break;}
   }
   if(this.entries.size>=this.capacity){this.report('climate_cache_reject');return Promise.reject(Error('Cache refresh capacity exhausted'));}
  }
  this.report('climate_cache_miss');
  const promise=Promise.resolve().then(load);
  const entry:Entry<T>={promise,expires:0,pending:true};
  this.entries.set(key,entry);
  void promise.then(()=>{
   if(this.entries.get(key)===entry){entry.pending=false;entry.expires=this.now()+this.ttlMs;}
  },()=>{
   this.report('climate_cache_failed');
   if(this.entries.get(key)===entry)this.entries.delete(key);
  });
  return promise;
 }
}
