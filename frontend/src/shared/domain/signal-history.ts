/** Technical telemetry is raw; zero is a value and RSSI alone is not an online indicator. */
export const signalLabels:Record<string,string>={
 ws80_rssi:'WS80 · RSSI',wh26_rssi:'WH26 · RSSI',wh31_ch1_rssi:'WH31 · kanál 1 · RSSI',
 wh40_rssi:'WH40 · RSSI',wh41_ch1_rssi:'WH41 · kanál 1 · RSSI',
 wh51_ch1_rssi:'WH51 · kanál 1 · RSSI',wh57_rssi:'WH57 · RSSI',
 ws80_sig:'WS80 · kvalita příjmu',wh31_ch1_sig:'WH31 · kanál 1 · kvalita příjmu',
 wh31_ch2_sig:'WH31 · kanál 2 · kvalita příjmu',wh51_ch1_sig:'WH51 · kanál 1 · kvalita příjmu',
 ws80_batt:'WS80 · baterie',soilMoistBatt1:'Půdní čidlo · baterie',pm25_Batt1:'PM2,5 · baterie',
 lightning_Batt:'Detektor blesků · baterie',batteryStatus1:'Baterie · obecný kanál 1',batteryStatus2:'Baterie · obecný kanál 2'
};
export const batteryLabels:Record<string,string>={
 ws80_batt:'Hodnota odpovídá napětí; jednotku ověřit podle místního mapování.',
 soilMoistBatt1:'Hodnota odpovídá napětí; jednotku ověřit podle místního mapování.',
 pm25_Batt1:'Surová úroveň baterie, nikoli napětí ve voltech.',
 lightning_Batt:'Surová úroveň baterie, nikoli napětí ve voltech.',
 batteryStatus1:'Surový stav baterie; fyzické přiřazení není ověřené.',
 batteryStatus2:'Surový stav baterie; fyzické přiřazení není ověřené.'
};
export type SignalRow={dateTime:number;interval:number;values:(number|null)[]};
export type SignalHistory={schemaVersion:'1';source:'weewx_archive';receiver:'GW3000';unit:'raw';
 hours:number;fromExclusive:number;toInclusive:number;columns:string[];rows:SignalRow[]};
export function parseSignalHistory(value:unknown,hours:number):SignalHistory{
 const d=value as Partial<SignalHistory>|null;
 if(!d||d.schemaVersion!=='1'||d.source!=='weewx_archive'||d.receiver!=='GW3000'||d.unit!=='raw'||
    ![6,24,72,168].includes(hours)||d.hours!==hours||
    typeof d.fromExclusive!=='number'||typeof d.toInclusive!=='number'||
    !Number.isSafeInteger(d.fromExclusive)||!Number.isSafeInteger(d.toInclusive)||
    d.toInclusive-d.fromExclusive!==hours*3600||
    !Array.isArray(d.columns)||d.columns.length>Object.keys(signalLabels).length||
    new Set(d.columns).size!==d.columns.length||d.columns.some(c=>!Object.hasOwn(signalLabels,c))||
    !Array.isArray(d.rows)||d.rows.length>2500||(!d.columns.length&&d.rows.length))
  throw Error('Neplatná historie signálu');
 let previous=d.fromExclusive;
 for(const row of d.rows){
  if(!row||!Number.isSafeInteger(row.dateTime)||row.dateTime<=previous||row.dateTime>d.toInclusive||
     !Number.isSafeInteger(row.interval)||row.interval<1||row.interval>120||
     !Array.isArray(row.values)||row.values.length!==d.columns.length||
     row.values.some(v=>v!==null&&(typeof v!=='number'||!Number.isFinite(v))))
   throw Error('Neplatný záznam signálu');
  previous=row.dateTime;
 }
 return d as SignalHistory;
}
export function signalSummary(rows:SignalRow[],index:number){
 let count=0,min:number|null=null,max:number|null=null,last:number|null=null,lastAt:number|null=null;
 for(const row of rows){
  const value=row.values[index];
  if(typeof value!=='number'||!Number.isFinite(value))continue;
  count++;min=min===null?value:Math.min(min,value);max=max===null?value:Math.max(max,value);
  last=value;lastAt=row.dateTime;
 }
 return {count,min,max,last,lastAt,latest:rows.at(-1)?.values[index]??null};
}
export function signalSegments(rows:SignalRow[],index:number):[number,number][][]{
 const segments:[number,number][][]=[];
 let previous:number|null=null,active:[number,number][]|null=null;
 for(const row of rows){
  const value=row.values[index];
  if(typeof value!=='number'||!Number.isFinite(value)){active=null;previous=row.dateTime;continue;}
  // Archive timestamps denote interval ends. Do not bridge uncovered time or NULLs.
  if(!active||previous===null||row.dateTime-previous>row.interval*60+1){
   active=[];segments.push(active);
  }
  active.push([row.dateTime,value]);previous=row.dateTime;
 }
 return segments;
}
