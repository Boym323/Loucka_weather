import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveHub} from '../src/live.js';
import {buildApp} from '../src/app.js';
import {streamEventUnits} from '../src/observation-routes.js';
import type {GatewaySnapshot} from '../src/gateway.js';
const stamp='2026-11-28T12:00:00.000Z';
const snapshot:GatewaySnapshot={schemaVersion:'1',source:'ecowitt_gw3000_custom',stationType:'GW3000',
 receivedAt:stamp,observedAt:stamp,units:'metricwx',readings:{outTemp:0,windSpeed:10,rainRate:25.4,barometer:1013.25,outHumidity:0,soilMoisture1:20}};
test('SSE unit projection preserves original replay and provenance',()=>{
 const hub=new LiveHub();hub.enableGateway();let captured:Parameters<typeof streamEventUnits>[0]|undefined;
 hub.subscribe(e=>{captured=e;});hub.publishGateway(snapshot);assert.ok(captured);
 const us=streamEventUnits(captured,'us'),metric=streamEventUnits(captured,'metric');
 const read=(e:typeof us)=>e.readings as Record<string,{value:number;unit:string;source:string}>;
 assert.equal(us.units,'us');assert.equal(read(us).outTemp?.value,32);
 assert.equal(read(us).outTemp?.unit,'degF');assert.equal(read(us).rainRate?.value,1);
 assert.equal(read(metric).windSpeed?.value,36);assert.equal(read(metric).windSpeed?.unit,'km_per_h');
 assert.equal(read(us).outHumidity?.value,0);assert.equal(read(us).soilMoisture1?.value,20);
 assert.equal(read(us).outTemp?.source,'gw3000_live');assert.equal(us.eventId,captured.eventId);
 assert.equal(read(captured).outTemp?.value,0);assert.equal(captured.units,'metricwx');
 assert.equal(streamEventUnits(captured,'metricwx'),captured);
 const marker=hub.publishArchive({emittedAt:1,changeType:'appended',from:1,to:2,latest:2,changedRecords:1});
 assert.equal(streamEventUnits(marker,'us'),marker);
 const reset=hub.publishReset(2);assert.equal(streamEventUnits(reset,'us').units,'us');
});
test('SSE snapshot, new gateway observation and replay use requested units', {timeout:10000},async t=>{
 const hub=new LiveHub();hub.enableGateway();hub.publishGateway(snapshot);
 const app=buildApp({latest:async()=>null,history:async()=>[],ping:async()=>{}},()=>new Date(stamp),hub);
 t.after(()=>app.close());
 const address=await app.listen({host:'127.0.0.1',port:0});
 for(const mode of ['us','metric','metricwx'] as const){
  const readStream=async(last?:string)=>{
   const response=await fetch(address+'/api/v1/live?units='+mode,{headers:last?{'Last-Event-ID':last}:{},signal:AbortSignal.timeout(3000)});
   assert.equal(response.status,200);assert.ok(response.body);
   const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
   return {reader,next:async()=>{
    while(!buffer.includes('\n\n')){const part=await reader.read();assert.equal(part.done,false);buffer+=decoder.decode(part.value,{stream:true});}
    const boundary=buffer.indexOf('\n\n'),frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);
    const line=frame.split('\n').find(x=>x.startsWith('data: '));assert.ok(line);
    return JSON.parse(line.slice(6));
   }};
  };
  const stream=await readStream();let anchor='';
  try{
   const first=await stream.next();assert.equal(first.units,mode);assert.equal(first.source,'gw3000_live');
   assert.equal(first.readings.outTemp.value,mode==='us'?32:0);
   hub.publishGateway(snapshot);const next=await stream.next();assert.equal(next.units,mode);anchor=next.eventId;
   hub.publishGateway({...snapshot,readings:{...snapshot.readings,outTemp:10}});
  }finally{await stream.reader.cancel();}
  const replay=await readStream(anchor);
  try{const event=await replay.next();assert.equal(event.units,mode);assert.equal(event.readings.outTemp.value,mode==='us'?50:10);}
  finally{await replay.reader.cancel();}
  hub.publishGateway(snapshot);
 }
});
