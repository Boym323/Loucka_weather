import test from 'node:test';
import assert from 'node:assert/strict';
import {BoundedRefreshCache} from '../src/bounded-refresh-cache.js';
test('pending requests coalesce beyond TTL and TTL starts on completion',async()=>{
 let time=0,count=0,finish!:(n:number)=>void;
 const gate=new Promise<number>(resolve=>{finish=resolve;});
 const cache=new BoundedRefreshCache<number>(2,100,()=>time);
 const load=()=>{count++;return gate;};
 const first=cache.get('a',load);time=500;
 assert.equal(cache.get('a',load),first);
 finish(42);assert.equal(await first,42);assert.equal(count,1);
 time=599;assert.equal(await cache.get('a',async()=>99),42);
 time=600;assert.equal(await cache.get('a',async()=>99),99);
});
test('capacity does not evict pending work, failures release slots, completed entries evict',async()=>{
 const cache=new BoundedRefreshCache<number>(1,1000);
 let reject!:(e:Error)=>void;
 const gate=new Promise<number>((_,r)=>{reject=r;});
 const first=cache.get('a',()=>gate);
 await assert.rejects(cache.get('b',async()=>2),/capacity/);
 assert.equal(cache.get('a',async()=>9),first);
 reject(Error('upstream'));await assert.rejects(first,/upstream/);
 assert.equal(await cache.get('b',async()=>2),2);
 assert.equal(await cache.get('a',async()=>3),3);
});
