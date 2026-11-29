/** Time coverage of archive evidence, not hardware uptime or radio packet counts. */
import type {FastifyInstance} from 'fastify';
import type {ArchiveReader,SignalHistorySnapshot,SignalHistoryRow} from './store.js';
import {signalColumns} from './signal-history.js';
import {bad,conditional} from './http-contract.js';

export const analysisColumns=[...signalColumns,'windSpeed','outTemp','outHumidity'] as const;
export const analysisRowLimit=10000;
export const sensorEvidence=[
 {id:'ws80',column:'windSpeed',kind:'measurement'},
 {id:'wh26',column:'wh26_rssi',kind:'rssi'},
 {id:'wh31_ch1',column:'wh31_ch1_sig',kind:'signal'},
 {id:'wh31_ch2',column:'wh31_ch2_sig',kind:'signal'},
 {id:'wh40',column:'wh40_rssi',kind:'rssi'},
 {id:'wh41_ch1',column:'wh41_ch1_rssi',kind:'rssi'},
 {id:'wh51_ch1',column:'wh51_ch1_sig',kind:'signal'},
 {id:'wh57',column:'wh57_rssi',kind:'rssi'}
] as const;
export type CoverageState='available'|'missing'|'unknown';
type Span={start:number;end:number;state:CoverageState};
type Bin=[number,number,number];
const periods=[24,168,720] as const;
const indexOfState:Record<CoverageState,0|1|2>={available:0,missing:1,unknown:2};
const companion:Partial<Record<string,string>>={
 ws80_rssi:'windSpeed',wh31_ch1_rssi:'wh31_ch1_sig',wh51_ch1_rssi:'wh51_ch1_sig'
};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
function validate(s:SignalHistorySnapshot,from:number,to:number){
 if(!Array.isArray(s.columns)||!Array.isArray(s.rows)||s.columns.length>analysisColumns.length||
   new Set(s.columns).size!==s.columns.length||
   s.columns.some(c=>!(analysisColumns as readonly string[]).includes(c))||
   s.rows.length>analysisRowLimit||(!s.columns.length&&s.rows.length))throw Error('Invalid analysis shape');
 let previous=from;
 for(const r of s.rows){
  if(!r||!Number.isSafeInteger(r.dateTime)||r.dateTime<=previous||r.dateTime>to||
    !Number.isSafeInteger(r.interval)||r.interval<1||r.interval>120||
    !Array.isArray(r.values)||r.values.length!==s.columns.length||
    r.values.some(v=>v!==null&&!finite(v)))throw Error('Invalid analysis row');
  previous=r.dateTime;
 }
}
function coverage(rows:SignalHistoryRow[],index:number,from:number,to:number,hours:number){
 const spans:Span[]=[];
 const add=(start:number,end:number,state:CoverageState)=>{
  if(end<=start)return;
  const last=spans.at(-1);
  if(last&&last.end===start&&last.state===state)last.end=end;
  else spans.push({start,end,state});
 };
 let cursor=from;
 for(const row of rows){
  if(row.dateTime<=from)continue;
  if(row.dateTime>to)break;
  // Clip overlaps rather than double count. An interval owns (start,end].
  const start=Math.max(cursor,from,row.dateTime-row.interval*60);
  add(cursor,start,'unknown');
  add(start,row.dateTime,index<0?'unknown':finite(row.values[index])?'available':'missing');
  cursor=row.dateTime;
 }
 add(cursor,to,'unknown');
 const totals:Bin=[0,0,0];
 const bins:Bin[]=Array.from({length:hours},()=>[0,0,0]);
 for(const span of spans){
  const i=indexOfState[span.state];totals[i]+=span.end-span.start;
  let start=span.start;
  while(start<span.end){
   const bucket=Math.floor((start-from)/3600);
   const end=Math.min(span.end,from+(bucket+1)*3600);
   bins[bucket]![i]+=end-start;start=end;
  }
 }
 return {availableSeconds:totals[0],missingSeconds:totals[1],unknownSeconds:totals[2],
  bins,gapCount:spans.filter(s=>s.state!=='available').length,
  recentGaps:spans.filter(s=>s.state!=='available').slice(-5).reverse()};
}
export function pearson(pairs:Iterable<readonly [number,number]>){
 let n=0,mx=0,my=0,xx=0,yy=0,xy=0;
 for(const [x,y] of pairs){
  if(!finite(x)||!finite(y))continue;
  n++;const dx=x-mx,dy=y-my;mx+=dx/n;my+=dy/n;
  xx+=dx*(x-mx);yy+=dy*(y-my);xy+=dx*(y-my);
 }
 const r=n>=30&&xx>1e-9&&yy>1e-9?xy/Math.sqrt(xx*yy):null;
 return {n,r:r!==null&&finite(r)?Math.max(-1,Math.min(1,r)):null};
}
export function analyzeSensors(snapshot:SignalHistorySnapshot,toInclusive:number){
 const from=toInclusive-720*3600;
 validate(snapshot,from,toInclusive);
 const cols=snapshot.columns,rows=snapshot.rows;
 return {
  schemaVersion:'1' as const,source:'weewx_archive' as const,receiver:'GW3000' as const,
  toInclusive,method:'archive_interval_coverage' as const,
  periods:periods.map(hours=>{
   const start=toInclusive-hours*3600;
   const selected=rows.filter(row=>row.dateTime>start);
   const sensors=sensorEvidence.map(sensor=>{
    const index=cols.indexOf(sensor.column);
    return {...sensor,channelAvailable:index>=0,...coverage(selected,index,start,toInclusive,hours)};
   });
   const correlations=signalColumns.filter(c=>cols.includes(c)).map(column=>{
    const i=cols.indexOf(column),gate=companion[column],g=gate?cols.indexOf(gate):-1;
    const paired=(weather:string)=>{
     const w=cols.indexOf(weather);
     return pearson(selected.flatMap(row=>{
      const x=row.values[w],y=row.values[i];
      // Do not correlate retained WS80 RSSI with weather during missing wind.
      // Paired signal channels are also required when present.
      if(gate&&(g<0||!finite(row.values[g])))return [];
      return finite(x)&&finite(y)?[[x,y] as const]:[];
     }));
    };
    return {column,gate:gate??null,temperature:paired('outTemp'),humidity:paired('outHumidity')};
   });
   return {hours,fromExclusive:start,sensors,correlations};
  })
 };
}
type Analysis=ReturnType<typeof analyzeSensors>;
export function registerSensorAnalysis(app:FastifyInstance,reader:ArchiveReader,now:()=>Date){
 let cache:{expires:number;promise:Promise<Analysis>}|undefined;
 app.get('/api/v1/diagnostics/sensors/analysis',{
  schema:{querystring:{type:'object',additionalProperties:false,properties:{}}}
 },async(req,reply)=>{
  if(!reader.sensorAnalysisHistory)return bad(reply,req.id,'SOURCE_UNAVAILABLE','Sensor analysis unavailable',503);
  const current=now().getTime();
  if(!cache||cache.expires<=current){
   // Fixed completed 5-minute cutoff with one archive interval grace; do not
   // anchor to the last available row, which would hide an archive outage.
   const to=Math.floor(current/300_000)*300-300;
   const read=reader.sensorAnalysisHistory.bind(reader);
   const promise=(async()=>analyzeSensors(await read(to-720*3600,to),to))();
   const entry={expires:Infinity,promise};cache=entry;
   void promise.then(()=>{entry.expires=now().getTime()+300_000;},()=>{if(cache===entry)cache=undefined;});
  }
  try{return conditional(req,reply,await cache.promise,'public, max-age=60');}
  catch{return bad(reply,req.id,'SOURCE_UNAVAILABLE','Sensor analysis unavailable',503);}
 });
}
