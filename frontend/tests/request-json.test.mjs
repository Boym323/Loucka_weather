import test from 'node:test';
import assert from 'node:assert/strict';
import {requestJson} from '../src/shared/api/request-json.ts';
import {createConcurrentRequest} from '../src/shared/api/concurrent-request.ts';
const stalled=(_url,{signal})=>new Promise((_,reject)=>{
 signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
});
test('stalled fetch has a deadline and propagates caller abort',async()=>{
 await assert.rejects(requestJson('/test',undefined,20,stalled),{name:'TimeoutError'});
 const controller=new AbortController();
 const request=requestJson('/test',controller.signal,5000,stalled);
 controller.abort();await assert.rejects(request,{name:'AbortError'});
});
test('Retry-After beyond budget and invalid requests never cause a retry',async()=>{
 let calls=0;
 const unavailable=async()=>{calls++;return new Response('',{status:503,headers:{'Retry-After':'60'}});};
 await assert.rejects(requestJson('/test',undefined,100,unavailable),/503/);
 assert.equal(calls,1);
 await assert.rejects(requestJson('/test',undefined,100,async()=>{calls++;return new Response('',{status:400});}),/400/);
 assert.equal(calls,2);
});
test('abort interrupts backoff without a second fetch',async()=>{
 let calls=0;const controller=new AbortController();
 const pending=requestJson('/test',controller.signal,5000,async()=>{calls++;return new Response('',{status:429});});
 setTimeout(()=>controller.abort(),20);
 await assert.rejects(pending,{name:'AbortError'});assert.equal(calls,1);
});
test('one shared caller abort does not terminate another caller',async()=>{
 let finish;
 const shared=createConcurrentRequest(signal=>requestJson('/test',signal,5000,()=>new Promise(resolve=>{finish=resolve;})));
 const controller=new AbortController();
 const first=shared.get(controller.signal),second=shared.get();
 controller.abort();await assert.rejects(first,{name:'AbortError'});
 finish(new Response('{"ok":true}',{status:200}));
 assert.deepEqual(await second,{ok:true});
});
