import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeSensors,pearson} from '../src/sensor-analysis.js';
import {buildApp} from '../src/app.js';
import type {ArchiveReader} from '../src/store.js';

const to=720*3600;
test('availability counts time, not rows; zero valid, NULL and absent archive distinct, overlaps clipped',()=>{
 const result=analyzeSensors({columns:['windSpeed','ws80_rssi','wh31_ch2_sig'],rows:[
  {dateTime:to-600,interval:5,values:[0,-96,null]},
  {dateTime:to-300,interval:10,values:[null,-96,null]},
  {dateTime:to,interval:1,values:[4,-95,null]}
 ]},to);
 const d=result.periods[0]!.sensors[0]!;
 assert.equal(d.availableSeconds,360);assert.equal(d.missingSeconds,300);
 assert.equal(d.unknownSeconds,86400-660);
 assert.deepEqual(d.bins.at(-1),[360,300,2940]);
 assert.equal(d.recentGaps[0]!.state,'unknown');
 assert.equal(result.periods[0]!.sensors.find(s=>s.id==='wh26')!.unknownSeconds,86400);
 assert.equal(result.periods[0]!.sensors.find(s=>s.id==='wh31_ch2')!.availableSeconds,0);
 for(const p of result.periods)for(const s of p.sensors){
  assert.equal(s.availableSeconds+s.missingSeconds+s.unknownSeconds,p.hours*3600);
  assert.equal(s.bins.length,p.hours);
 }
});
test('Pearson rejects too few or constant pairs; weather matching excludes stale WS80 RSSI',()=>{
 assert.equal(pearson(Array.from({length:29},(_,i)=>[i,i] as const)).r,null);
 assert.equal(pearson(Array.from({length:40},(_,i)=>[i,3] as const)).r,null);
 assert.ok(Math.abs(pearson(Array.from({length:40},(_,i)=>[i,-i] as const)).r!+1)<1e-12);
 const rows=Array.from({length:60},(_,i)=>({dateTime:to-(59-i)*300,interval:5,
  values:[i<30?null:0,-100+i, i,100-i]}));
 const result=analyzeSensors({columns:['windSpeed','ws80_rssi','outTemp','outHumidity'],rows},to);
 const corr=result.periods[0]!.correlations[0]!;
 assert.equal(corr.temperature.n,30);assert.equal(corr.temperature.r,1);
 assert.equal(corr.humidity.r,-1);
});
test('single bounded 30d query shared; cutoff independent of last row; reject unexpected query',async t=>{
 let calls=0;const now=()=>new Date((to+300)*1000);
 const reader:ArchiveReader={latest:async()=>null,history:async()=>[],ping:async()=>{},
  sensorAnalysisHistory:async(from,end)=>{calls++;assert.equal(end,to);assert.equal(end-from,720*3600);
   return {columns:['windSpeed'],rows:[]};}};
 const app=buildApp(reader,now);t.after(()=>app.close());
 const url='/api/v1/diagnostics/sensors/analysis';
 const [a,b]=await Promise.all([app.inject(url),app.inject(url)]);
 assert.equal(a.statusCode,200);assert.equal(b.statusCode,200);assert.equal(calls,1);
 assert.equal(a.json().periods[2].sensors[0].unknownSeconds,720*3600);
 assert.equal((await app.inject(url+'?metric=secret')).statusCode,400);
});
