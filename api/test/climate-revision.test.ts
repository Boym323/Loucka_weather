import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveHub} from '../src/live.js';
import {buildApp} from '../src/app.js';
test('known historical correction invalidates climate cache; append alone does not',async t=>{
 const hub=new LiveHub();let calls=0;
 const app=buildApp({latest:async()=>null,history:async()=>[],ping:async()=>{},dailySummaries:async()=>{calls++;return [];}},()=>new Date('2026-11-02T12:00:00Z'),hub);
 t.after(()=>app.close());
 const url='/api/v1/climate/temperature-years';
 assert.equal((await app.inject(url)).statusCode,200);assert.equal(calls,1);
 hub.publishArchive({emittedAt:100,changeType:'appended',from:100,to:100,latest:100,changedRecords:1});
 assert.equal((await app.inject(url)).statusCode,200);assert.equal(calls,1);
 hub.publishArchive({emittedAt:101,changeType:'revised',from:1,to:2,latest:100,changedRecords:1});
 assert.equal((await app.inject(url)).statusCode,200);assert.equal(calls,2);
 hub.publishReset(102);
 assert.equal((await app.inject(url)).statusCode,200);assert.equal(calls,3);
});
test('historical change during climate load never publishes the old result',async t=>{
 const hub=new LiveHub();let finish!:()=>void,entered!:()=>void;
 const gate=new Promise<void>(resolve=>{finish=resolve;});
 const started=new Promise<void>(resolve=>{entered=resolve;});
 const app=buildApp({latest:async()=>null,history:async()=>[],ping:async()=>{},dailySummaries:async()=>{entered();await gate;return [];}},()=>new Date('2026-11-02T12:00:00Z'),hub);
 t.after(async()=>{finish();await app.close();});
 const first=app.inject('/api/v1/climate/temperature-years').then(r=>r);
 await started;hub.publishReset(100);finish();
 assert.equal((await first).statusCode,503);
 assert.equal((await app.inject('/api/v1/climate/temperature-years')).statusCode,200);
});
