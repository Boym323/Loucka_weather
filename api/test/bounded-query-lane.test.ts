import test from 'node:test';
import assert from 'node:assert/strict';
import {BoundedQueryLane} from '../src/bounded-query-lane.js';
test('bulk lane reserves capacity, rejects overload and drains in FIFO order',async()=>{
 const lane=new BoundedQueryLane(2,1000);let finish!:(n:number)=>void;const order:number[]=[];
 const a=lane.run(()=>new Promise<number>(resolve=>{finish=resolve;}));
 const b=lane.run(async()=>{order.push(2);return 2;});
 const c=lane.run(async()=>{order.push(3);return 3;});
 assert.equal(lane.running,1);assert.equal(lane.queued,2);
 await assert.rejects(lane.run(async()=>4),/capacity/);
 finish(1);assert.deepEqual(await Promise.all([a,b,c]),[1,2,3]);assert.deepEqual(order,[2,3]);
});
test('queue expiry never frees active query and expired work never starts',async()=>{
 const lane=new BoundedQueryLane(1,20);let finish!:()=>void,started=false;
 const active=lane.run(()=>new Promise<void>(resolve=>{finish=resolve;}));
 await assert.rejects(lane.run(async()=>{started=true;}),/deadline/);
 assert.equal(started,false);assert.equal(lane.running,1);assert.equal(lane.queued,0);
 const next=lane.run(async()=>42);finish();await active;assert.equal(await next,42);
});
test('close rejects queued work and leaves active settlement alone',async()=>{
 const lane=new BoundedQueryLane(2,1000);let finish!:()=>void;
 const a=lane.run(()=>new Promise<void>(resolve=>{finish=resolve;}));
 const b=lane.run(async()=>2);
 const rejected=assert.rejects(b,/closed/);
 lane.close();await rejected;await assert.rejects(lane.run(async()=>3),/closed/);
 assert.equal(lane.running,1);finish();await a;
});
