import test from 'node:test';
import assert from 'node:assert/strict';
import {readHistoricalDailySummaries} from '../src/historical-daily-reader.js';
import {localMidnight} from '../src/calendar-time.js';
import {buildApp} from '../src/app.js';
test('archive passes former 7500-day cutoff with adjacent bounded Prague pages',async()=>{
 const calls:number[][]=[];
 const rows=await readHistoricalDailySummaries(async(_m,from,to,limit)=>{calls.push([from,to,limit]);return [];},'outTemp','2009-01-01','2030-01-01');
 assert.deepEqual(rows,[]);assert.equal(calls.length,2);
 assert.equal(calls[0]![0],localMidnight('2009-01-01'));
 assert.equal(calls[0]![1],calls[1]![0]);
 assert.equal(calls[1]![1],localMidnight('2030-01-01'));
 assert.ok(calls.every(c=>c[2]!<=7501));
});
test('historical budget prevents additional pages',async()=>{
 let time=0,calls=0;
 await assert.rejects(readHistoricalDailySummaries(async()=>{calls++;time=20000;return [];},'rain','2009-01-01','2030-01-01',()=>time),/budget/);
 assert.equal(calls,1);
});
test('climate endpoints still work beyond the old cutoff',async t=>{
 let calls=0;
 const app=buildApp({latest:async()=>null,history:async()=>[],ping:async()=>{},dailySummaries:async()=>{calls++;return [];}},()=>new Date('2030-01-01T12:00:00Z'));
 t.after(()=>app.close());
 for(const url of ['/api/v1/climate/temperature-years','/api/v1/climate/annual-matrix?metric=outTemp','/api/v1/climate/records']){
  const result=await app.inject(url);assert.equal(result.statusCode,200,result.body);
 }
 assert.equal(calls,10);
});
