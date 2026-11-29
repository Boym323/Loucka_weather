import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildApp} from '../src/app.js';
import type {ArchiveReader} from '../src/store.js';
const time=Date.parse('2026-11-29T10:00:00Z');
const to=time/1000;
const reader=():ArchiveReader=>({latest:async()=>null,history:async()=>[],ping:async()=>{}});
test('signal history is bounded, cached, preserves zero and null, and rejects arbitrary queries',async t=>{
 let calls=0;let clock=time;
 const app=buildApp({...reader(),signalHistory:async(from,end)=>{
  calls++;assert.equal(end-from,72*3600);
  return {columns:['ws80_rssi','ws80_sig'],rows:[
   {dateTime:end-600,interval:5,values:[-96,0]},
   {dateTime:end-300,interval:5,values:[-96,null]},
   {dateTime:end,interval:5,values:[null,null]}
  ]};
 }},()=>new Date(clock));
 t.after(()=>app.close());
 const url='/api/v1/diagnostics/signals/history?hours=72';
 const [a,b]=await Promise.all([app.inject(url),app.inject(url)]);
 assert.equal(a.statusCode,200);assert.equal(b.statusCode,200);
 assert.equal(calls,1);assert.equal(a.json().receiver,'GW3000');
 assert.equal(a.json().fromExclusive,to-72*3600);
 assert.deepEqual(a.json().rows.map((r:{values:unknown})=>r.values),[[-96,0],[-96,null],[null,null]]);
 assert.equal((await app.inject({url,headers:{'if-none-match':String(a.headers.etag)}})).statusCode,304);
 assert.equal((await app.inject('/api/v1/diagnostics/signals/history?hours=999')).statusCode,400);
 assert.equal((await app.inject('/api/v1/diagnostics/signals/history?column=secret')).statusCode,400);
 assert.equal(calls,1);
 clock+=61_000;assert.equal((await app.inject(url)).statusCode,200);assert.equal(calls,2);
});
test('missing adapter and malformed telemetry fail closed',async t=>{
 const absent=buildApp(reader(),()=>new Date(time));
 t.after(()=>absent.close());
 assert.equal((await absent.inject('/api/v1/diagnostics/signals/history')).statusCode,503);
 let calls=0;
 const invalid=buildApp({...reader(),signalHistory:async()=>{calls++;return {
  columns:['not_allowlisted'],rows:[{dateTime:to,interval:5,values:[1]}]
 };}},()=>new Date(time));
 t.after(()=>invalid.close());
 assert.equal((await invalid.inject('/api/v1/diagnostics/signals/history')).statusCode,503);
 assert.equal((await invalid.inject('/api/v1/diagnostics/signals/history')).statusCode,503);
 assert.equal(calls,2);
});
