/** One distinct long scan, bounded subscribers, independent subscriber deadline.
 * A cancelled SQL call retains its slot until actual settlement.
 */
type Entry<T>={key:string;controller:AbortController;work:Promise<T>;subscribers:number};
export class HistoryBusyError extends Error{}
export class SharedHistoryWork<T>{
 private entry:Entry<T>|undefined;
 constructor(private readonly maxSubscribers=32){}
 run(key:string,load:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal,timeoutMs:number):Promise<T>{
  if(signal.aborted||timeoutMs<=0)return Promise.reject(Error('History request ended'));
  let entry=this.entry;
  if(entry&&(entry.key!==key||entry.controller.signal.aborted||entry.subscribers>=this.maxSubscribers))
   return Promise.reject(new HistoryBusyError('Historical aggregation busy'));
  if(!entry){
   const controller=new AbortController();
   const work=Promise.resolve().then(()=>load(controller.signal));
   entry={key,controller,work,subscribers:0};this.entry=entry;
   const owned=entry;
   const cleanup=()=>{if(this.entry===owned)this.entry=undefined;};
   void work.then(cleanup,cleanup);
  }
  const active=entry;active.subscribers++;
  return new Promise<T>((resolve,reject)=>{
   let finished=false;
   const done=(cancelled:boolean)=>{
    if(finished)return false;
    finished=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);
    active.subscribers--;
    if(cancelled&&active.subscribers===0)active.controller.abort();
    return true;
   };
   const cancel=()=>{if(done(true))reject(Error('History request ended'));};
   const timer=setTimeout(cancel,timeoutMs);
   signal.addEventListener('abort',cancel,{once:true});
   void active.work.then(value=>{if(done(false))resolve(value);},error=>{if(done(false))reject(error);});
   if(signal.aborted)cancel();
  });
 }
}
