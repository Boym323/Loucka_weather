/** Optional LAN gateway snapshots. No SQL writes; bounded local JSON file only.
 * Not enabled until GW3000_LIVE_ENABLED=YES is explicitly set on the staging API.
 */
import {constants} from 'node:fs';
import {createSafeDiagnostics} from './safe-diagnostics.js';
import {open} from 'node:fs/promises';
import {join} from 'node:path';
import type {LiveHub} from './live.js';

export type GatewayReading={value:number;unit:string;quality:'measured';source:'gw3000_live'};
export type GatewaySnapshot={
 schemaVersion:'1';source:'ecowitt_gw3000_custom'|'ecowitt_gw3000_lan_http';stationType:string;
 timestampMeaning?:'gateway_polled_at';
 receivedAt:string;observedAt:string;units:'metricwx';
 readings:Record<string,number>;
};
const units:Record<string,string>={
 outTemp:'degC',outHumidity:'percent',inTemp:'degC',inHumidity:'percent',
 barometer:'hPa',pressure:'hPa',windDir:'degree',windSpeed:'meter_per_second',
 windGust:'meter_per_second',rainRate:'mm_per_hour',
 radiation:'watt_per_meter_squared',UV:'uv_index',
 pm25_1:'microgram_per_cubic_meter',soilMoisture1:'percent'
};
export const LIVE_TTL_MS=120000;
const MAX_SNAPSHOT_BYTES=16384;
// Only reject physically impossible values, not merely unusual weather.
// 360 degrees (north) is accepted as an equivalent endpoint to zero.
function physicallyPossible(key:string,value:number):boolean{
 switch(key){
  case 'outHumidity':case 'inHumidity':case 'soilMoisture1':return value>=0&&value<=100;
  case 'windDir':return value>=0&&value<=360;
  case 'windSpeed':case 'windGust':case 'rainRate':case 'radiation':case 'UV':case 'pm25_1':return value>=0;
  case 'barometer':case 'pressure':return value>0;
  case 'outTemp':case 'inTemp':return value>=-273.15;
  default:return false;
 }
}
// The collector publishes a regular file atomically. Open once, reject links
// and special files, and cap bytes read even if the opened file grows.
async function readSnapshot(path:string):Promise<string|null>{
 const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.size>MAX_SNAPSHOT_BYTES)return null;
  const buffer=Buffer.alloc(MAX_SNAPSHOT_BYTES+1);
  let length=0;
  while(length<buffer.length){
   const {bytesRead}=await handle.read(buffer,length,buffer.length-length,length);
   if(bytesRead===0)break;
   length+=bytesRead;
  }
  return length>MAX_SNAPSHOT_BYTES?null:buffer.subarray(0,length).toString('utf8');
 }finally{await handle.close();}
}

export function validatedSnapshot(value:unknown,nowMs=Date.now()):GatewaySnapshot|null{
 if(!value||typeof value!=='object')return null;
 const data=value as Record<string,unknown>;
 if(data.schemaVersion!=='1'||
  (data.source!=='ecowitt_gw3000_custom'&&data.source!=='ecowitt_gw3000_lan_http')||
  data.units!=='metricwx'||
  typeof data.receivedAt!=='string'||typeof data.observedAt!=='string'||
  typeof data.stationType!=='string'||data.stationType.length>70||
  !data.readings||typeof data.readings!=='object')return null;
 const received=Date.parse(data.receivedAt),observed=Date.parse(data.observedAt);
 if(!Number.isFinite(received)||!Number.isFinite(observed)||
  received>nowMs+60000||observed>received+60000||received-observed>180000)return null;
 const raw=data.readings as Record<string,unknown>;
 const readings:Record<string,number>={};
 for(const [key,value] of Object.entries(raw)){
  if(!Object.hasOwn(units,key)||typeof value!=='number'||!Number.isFinite(value))continue;
  if(!physicallyPossible(key,value))continue;
  readings[key]=value;
 }
 if(Object.keys(readings).length<3)return null;
 return {schemaVersion:'1',source:data.source,units:'metricwx',
  stationType:data.stationType,receivedAt:data.receivedAt,observedAt:data.observedAt,
  ...(data.source==='ecowitt_gw3000_lan_http'?{timestampMeaning:'gateway_polled_at' as const}:{}),readings};
}
export function gatewayReadings(snapshot:GatewaySnapshot):Record<string,GatewayReading>{
 return Object.fromEntries(Object.entries(snapshot.readings).map(([name,value])=>[
  name,{value,unit:units[name]??'',quality:'measured',source:'gw3000_live'}
 ]));
}
export class GatewayObserver{
 private timer:ReturnType<typeof setInterval>|undefined;
 private lastStamp='';
 private busy=false;
 private generation=0;
 private failed=false;
 constructor(private readonly hub:LiveHub,
  private readonly file=join(process.env.LOUCKA_LIVE_DIR||'/var/lib/loucka-live','latest.json'),
  private readonly now:()=>Date=()=>new Date(),
  private readonly diagnostics=createSafeDiagnostics()){}
 private failure(){this.failed=true;this.diagnostics.record('gateway_poll_failed');}
 async poll():Promise<void>{
  if(this.busy)return;this.busy=true;
  const generation=this.generation;
  try{
   const payload=await readSnapshot(this.file);
   if(generation!==this.generation)return;
   if(payload===null){this.failure();return;}
   const snapshot=validatedSnapshot(JSON.parse(payload),this.now().getTime());
   if(!snapshot){this.failure();return;}
   const received=Date.parse(snapshot.receivedAt);
   if(this.now().getTime()-received>LIVE_TTL_MS){this.failure();return;}
   if(this.failed)this.diagnostics.record('gateway_poll_recovered');
   this.failed=false;this.diagnostics.record('gateway_poll_ok');
   if(snapshot.receivedAt!==this.lastStamp){
    // The collector creates a new timestamp only for an authentic gateway upload.
    this.lastStamp=snapshot.receivedAt;
    this.hub.publishGateway(snapshot);
   }
  }catch{if(generation===this.generation)this.failure();/* No exception or path is logged. */}
  finally{this.busy=false;}
 }
 start(){
  if(this.timer)return;
  this.hub.enableGateway();
  void this.poll();
  this.timer=setInterval(()=>void this.poll(),2500);
  this.timer.unref();
 }
 stop(){this.generation++;if(this.timer){clearInterval(this.timer);this.timer=undefined;}}
}
