/** Bounded, cached raw receiver telemetry. No inference of an online state. */
import type {FastifyInstance} from 'fastify';
import type {ArchiveReader,SignalHistorySnapshot} from './store.js';
import {bad,conditional} from './http-contract.js';

export const signalColumns=["ws80_rssi","wh26_rssi","wh31_ch1_rssi","wh40_rssi","wh41_ch1_rssi","wh51_ch1_rssi","wh57_rssi","ws80_sig","wh31_ch1_sig","wh31_ch2_sig","wh51_ch1_sig"] as const;
export const batteryColumns=["ws80_batt","soilMoistBatt1","pm25_Batt1","lightning_Batt","batteryStatus1","batteryStatus2"] as const;
export const diagnosticHistoryColumns=[...signalColumns,...batteryColumns] as const;
export const signalHistoryLimit=2500;
const periods=[6,24,72,168] as const;
type SignalResponse=SignalHistorySnapshot & {
 schemaVersion:'1';source:'weewx_archive';receiver:'GW3000';unit:'raw';
 hours:number;fromExclusive:number;toInclusive:number;
};
function validate(snapshot:SignalHistorySnapshot,from:number,to:number):void{
 if(!Array.isArray(snapshot.columns)||!Array.isArray(snapshot.rows)||
    snapshot.columns.length>diagnosticHistoryColumns.length||new Set(snapshot.columns).size!==snapshot.columns.length||
    snapshot.columns.some(c=>!(diagnosticHistoryColumns as readonly string[]).includes(c))||
    snapshot.rows.length>signalHistoryLimit||(!snapshot.columns.length&&snapshot.rows.length))
  throw Error('Invalid signal history shape');
 let previous=from;
 for(const row of snapshot.rows){
  if(!Number.isSafeInteger(row.dateTime)||row.dateTime<=previous||row.dateTime>to||
     !Number.isSafeInteger(row.interval)||row.interval<1||row.interval>120||
     !Array.isArray(row.values)||row.values.length!==snapshot.columns.length||
     row.values.some(v=>v!==null&&(typeof v!=='number'||!Number.isFinite(v))))
   throw Error('Invalid signal history row');
  previous=row.dateTime;
 }
}
export function registerSignalHistory(app:FastifyInstance,reader:ArchiveReader,now:()=>Date){
 // One in-flight or 60-second cached batch per fixed period, not one SQL scan per visitor.
 const cache=new Map<number,{expires:number;promise:Promise<SignalResponse>}>();
 app.get<{Querystring:{hours?:string}}>('/api/v1/diagnostics/signals/history',{
  schema:{querystring:{type:'object',additionalProperties:false,properties:{
   hours:{type:'string',enum:periods.map(String)}
  }}}
 },async(req,reply)=>{
  const hours=Number(req.query.hours??24);
  if(!(periods as readonly number[]).includes(hours))
   return bad(reply,req.id,'BAD_REQUEST','Invalid signal history period');
  if(!reader.signalHistory)return bad(reply,req.id,'SOURCE_UNAVAILABLE','Signal history unavailable',503);
  const current=now().getTime();
  let entry=cache.get(hours);
  if(!entry||entry.expires<=current){
   const toInclusive=Math.floor(current/1000),fromExclusive=toInclusive-hours*3600;
   const fetchHistory=reader.signalHistory.bind(reader);
   const promise=(async():Promise<SignalResponse>=>{
    const snapshot=await fetchHistory(fromExclusive,toInclusive);
    validate(snapshot,fromExclusive,toInclusive);
    return {schemaVersion:'1',source:'weewx_archive',receiver:'GW3000',unit:'raw',
     hours,fromExclusive,toInclusive,...snapshot};
   })();
   const next={expires:Infinity,promise};
   cache.set(hours,next);entry=next;
   void promise.then(()=>{next.expires=now().getTime()+60_000;},()=>{
    if(cache.get(hours)===next)cache.delete(hours);
   });
  }
  try{return conditional(req,reply,await entry.promise,'public, max-age=30');}
  catch{return bad(reply,req.id,'SOURCE_UNAVAILABLE','Signal history unavailable',503);}
 });
}
