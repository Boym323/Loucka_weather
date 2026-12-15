import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedHistoryWork,HistoryBusyError} from '../src/shared-history-work.js';
test('one disconnected subscriber does not cancel the other; distinct work is rejected',async()=>{
 const lane=new SharedHistoryWork<number>(2);let finish!:(n:number)=>void,shared!:AbortSignal,calls=0;
 const load=(s:AbortSignal)=>{shared=s;calls++;return new Promise<number>(r=>{finish=r;});};
 const a=new AbortController(),b=new AbortController();
 const one=lane.run('same',load,a.signal,1000),two=lane.run('same',load,b.signal,1000);
 await Promise.resolve();
 await assert.rejects(lane.run('other',load,b.signal,1000),HistoryBusyError);
 await assert.rejects(lane.run('same',load,b.signal,1000),HistoryBusyError);
 const cancelled=assert.rejects(one,/ended/);a.abort();await cancelled;
 assert.equal(shared.aborted,false);finish(42);assert.equal(await two,42);assert.equal(calls,1);
});
test('all disconnected clients cancel further work but slot stays held until actual settlement',async()=>{
 const lane=new SharedHistoryWork<number>();let finish!:(n:number)=>void,shared!:AbortSignal;
 const a=new AbortController(),b=new AbortController();
 const pending=lane.run('same',s=>{shared=s;return new Promise(r=>{finish=r;});},a.signal,1000);
 await Promise.resolve();const cancelled=assert.rejects(pending,/ended/);a.abort();await cancelled;
 assert.equal(shared.aborted,true);
 await assert.rejects(lane.run('new',async()=>2,b.signal,1000),HistoryBusyError);
 finish(1);await new Promise(r=>setImmediate(r));assert.equal(await lane.run('new',async()=>2,b.signal,1000),2);
});
test('subscriber deadline rejects without pretending the upstream query settled',async()=>{
 const lane=new SharedHistoryWork<number>();let finish!:(n:number)=>void;
 const a=new AbortController();
 await assert.rejects(lane.run('same',()=>new Promise(r=>{finish=r;}),a.signal,15),/ended/);
 await assert.rejects(lane.run('same',async()=>2,a.signal,1000),HistoryBusyError);
 finish(1);await new Promise(r=>setImmediate(r));assert.equal(await lane.run('same',async()=>2,a.signal,1000),2);
});
