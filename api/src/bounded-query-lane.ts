/** Bounded FIFO for bulk SELECTs; the slot is held until actual settlement.
 * Queue expiry never aborts or releases a running database statement.
 */
type Task={start:()=>void;reject:(reason:Error)=>void;timer:ReturnType<typeof setTimeout>};
export class BoundedQueryLane{
 private active=false;
 private closed=false;
 private readonly queue:Task[]=[];
 constructor(private readonly maxQueued:number,private readonly maxWaitMs:number){
  if(!Number.isSafeInteger(maxQueued)||maxQueued<0||!Number.isFinite(maxWaitMs)||maxWaitMs<=0)throw Error('Invalid query lane limits');
 }
 get queued():number{return this.queue.length;}
 get running():number{return this.active?1:0;}
 run<T>(load:()=>Promise<T>):Promise<T>{
  if(this.closed)return Promise.reject(Error('Bulk query lane closed'));
  return new Promise<T>((resolve,reject)=>{
   const start=()=>{
    this.active=true;
    void Promise.resolve().then(load).then(resolve,reject).finally(()=>{
     this.active=false;
     const next=this.queue.shift();
     if(next){clearTimeout(next.timer);next.start();}
    });
   };
   if(!this.active){start();return;}
   if(this.queue.length>=this.maxQueued){reject(Error('Bulk query capacity exhausted'));return;}
   const task:Task={start,reject,timer:setTimeout(()=>{
    const index=this.queue.indexOf(task);
    if(index>=0){this.queue.splice(index,1);reject(Error('Bulk query queue deadline exceeded'));}
   },this.maxWaitMs)};
   this.queue.push(task);
  });
 }
 close():void{
  this.closed=true;
  for(const task of this.queue.splice(0)){clearTimeout(task.timer);task.reject(Error('Bulk query lane closed'));}
 }
}
