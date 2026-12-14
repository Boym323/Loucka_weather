/** A single deadline covers fetch, body parsing and all transient retries. */
const DEFAULT_TIMEOUT_MS=20000;
function delay(ms:number,signal:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
  signal.addEventListener('abort',cancel,{once:true});
 });
}
// A caller must regain control even when a fetch adapter or body reader
// ignores AbortSignal. Native fetch still receives the same signal.
function abortable<T>(work:Promise<T>,signal:AbortSignal,onLate?:(value:T)=>void):Promise<T>{
 return new Promise((resolve,reject)=>{
  const cancel=()=>reject(signal.reason);
  if(signal.aborted)cancel();else signal.addEventListener('abort',cancel,{once:true});
  void work.then(value=>{
   signal.removeEventListener('abort',cancel);
   if(signal.aborted){onLate?.(value);return;}
   resolve(value);
  },error=>{signal.removeEventListener('abort',cancel);reject(error);});
 });
}
function retryAfter(raw:string|null):number{
 if(raw===null)return 1200;
 if(/^\d+$/.test(raw))return Math.max(1000,Number(raw)*1000);
 const date=Date.parse(raw);
 return Number.isFinite(date)?Math.max(1000,date-Date.now()):1200;
}
export async function requestJson(path:string,signal?:AbortSignal,timeoutMs=DEFAULT_TIMEOUT_MS,fetcher:typeof fetch=fetch):Promise<unknown>{
 const controller=new AbortController();
 const cancel=()=>controller.abort(signal?.reason);
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
 const started=performance.now();
 const timer=setTimeout(()=>controller.abort(new DOMException('Vypršel časový limit API','TimeoutError')),timeoutMs);
 try{
  for(let attempt=0;attempt<3;attempt++){
   controller.signal.throwIfAborted();
   const response=await abortable(fetcher(path,{signal:controller.signal,headers:{Accept:'application/json'},credentials:'same-origin'}),controller.signal,
    late=>{void late.body?.cancel().catch(()=>{});});
   if([429,503,504].includes(response.status)&&attempt<2){
    const wait=Math.max(retryAfter(response.headers.get('Retry-After')),1200*(attempt+1))+Math.floor(Math.random()*250);
    // Do not retry before Retry-After or beyond the total request budget.
    if(wait>=timeoutMs-(performance.now()-started)){
     void response.body?.cancel().catch(()=>{});
     throw new Error('API HTTP '+response.status);
    }
    void response.body?.cancel().catch(()=>{});
    await delay(wait,controller.signal);
    continue;
   }
   if(!response.ok){void response.body?.cancel().catch(()=>{});throw new Error('API HTTP '+response.status);}
   return await abortable(response.json(),controller.signal) as unknown;
  }
  throw new Error('API retry exhausted');
 }finally{
  clearTimeout(timer);
  signal?.removeEventListener('abort',cancel);
 }
}
