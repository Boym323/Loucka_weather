import {localMidnight} from './calendar-time.js';
import type {Metric} from './metrics.js';
import type {DailySummaryRow} from './store.js';
const DAY_MS=86400000;
const CHUNK_DAYS=7500;
// The existing calendar implementation supports 2009–2100 inclusive.
// Preserve that finite horizon, while keeping each SQL page under its old limit.
export const MAX_CLIMATE_DAYS=(Date.UTC(2101,0,1)-Date.UTC(2009,0,1))/DAY_MS;
const civil=(date:string)=>Date.parse(date+'T00:00:00Z');
export async function readHistoricalDailySummaries(
 read:(metric:Metric,from:number,to:number,limit:number)=>Promise<DailySummaryRow[]>,
 metric:Metric,from:string,toExclusive:string,now:()=>number=()=>performance.now()
):Promise<DailySummaryRow[]>{
 const first=civil(from),last=civil(toExclusive),days=(last-first)/DAY_MS;
 if(!Number.isSafeInteger(days)||days<0||days>MAX_CLIMATE_DAYS||
  localMidnight(from)===null||localMidnight(toExclusive)===null)throw Error('Invalid bounded daily range');
 const started=now(),result:DailySummaryRow[]=[];
 for(let cursor=first;cursor<last;cursor+=CHUNK_DAYS*DAY_MS){
  if(now()-started>=20000)throw Error('Historical daily budget exhausted');
  const end=Math.min(last,cursor+CHUNK_DAYS*DAY_MS);
  const date=(v:number)=>new Date(v).toISOString().slice(0,10);
  const startEpoch=localMidnight(date(cursor)),endEpoch=localMidnight(date(end));
  if(startEpoch===null||endEpoch===null)throw Error('Invalid daily page boundary');
  const count=(end-cursor)/DAY_MS;
  const rows=await read(metric,startEpoch,endEpoch,count+1);
  if(now()-started>=20000)throw Error('Historical daily budget exhausted');
  if(rows.length>count)throw Error('Daily page exceeds its bound');
  let previous=startEpoch-1;
  for(const row of rows){
   if(row.dateTime<=previous||row.dateTime>=endEpoch||row.dateTime<startEpoch)throw Error('Invalid daily page ordering');
   previous=row.dateTime;result.push(row);
  }
 }
 return result;
}
