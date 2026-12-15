import {test} from 'node:test';
import {get} from 'node:http';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {buildApp} from '../src/app.js';
import {registerHistoryRoute} from '../src/history-route.js';
import type {ArchiveReader,ArchiveRow} from '../src/store.js';

const sample:ArchiveRow={dateTime:600,interval:5,usUnits:17,rain:0,outTemp:1};
const base='/api/v1/history?metric=rain&from=1970-01-01T00:00:00Z&to=1970-01-01T00:15:00Z&resolution=raw';
const calls:{metric:string;from:number;to:number;limit:number}[]=[];
const reader:ArchiveReader={
 latest:async()=>sample,
 history:async(metric,from,to,limit)=>{calls.push({metric,from,to,limit});return [sample];},
 ping:async()=>{}
};

test('standalone history registration matches composed application body and ETag',async t=>{
 const standalone=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false,coerceTypes:false}}});
 registerHistoryRoute(standalone,reader);
 const composed=buildApp(reader,()=>new Date('2026-11-28T12:00:00Z'));
 t.after(async()=>{await standalone.close();await composed.close();});
 const a=await standalone.inject(base),b=await composed.inject(base);
 assert.equal(a.statusCode,200,a.body);
 assert.equal(b.statusCode,200,b.body);
 assert.deepEqual(a.json(),b.json());
 assert.equal(a.headers.etag,b.headers.etag);
 assert.equal(a.headers['cache-control'],'no-cache');
 assert.deepEqual(a.json().points.map((p:{value:number|null})=>p.value),[null,0,null]);
 assert.deepEqual(calls.slice(-2),Array(2).fill({metric:'rain',from:0,to:900,limit:2001}));
 for(const tag of [String(a.headers.etag),'W/'+a.headers.etag,'*']){
  const result=await composed.inject({url:base,headers:{'if-none-match':tag}});
  assert.equal(result.statusCode,304);assert.equal(result.body,'');
  assert.equal(result.headers.etag,a.headers.etag);
 }
});
test('composed history preserves validation, dataset gate and bounded reads',async t=>{
 const app=buildApp(reader);t.after(()=>app.close());
 const start=calls.length;
 for(const [url,status,code] of [
  [base+'&unexpected=1',400,'BAD_REQUEST'],
  [base+'&limit=0',400,'BAD_REQUEST'],
  [base+'&dataset=approved',503,'DATASET_UNAVAILABLE'],
  [base.replace('metric=rain','metric=unknown'),400,'UNKNOWN_METRIC'],
  [base.replace('00:15:00Z','00:00:00Z'),422,'INVALID_RANGE']
 ] as const){
  const res=await app.inject(url);
  assert.equal(res.statusCode,status,res.body);
  const error=res.json();assert.equal(error.schemaVersion,'1');assert.equal(error.error.code,code);
  assert.equal(typeof error.error.requestId,'string');
 }
 assert.equal(calls.length,start);
});

test('long hourly scan rejects concurrent long work without blocking raw history and releases after success or failure',async t=>{
 let release!:()=>void,entered!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve;});
 const started=new Promise<void>(resolve=>{entered=resolve;});
 let scans=0;
 const app=buildApp({...reader,historyPage:async()=>{
  scans++;
  if(scans===1){entered();await wait;}
  if(scans===2)throw new Error('simulated upstream error');
  return [sample];
 }});
 t.after(async()=>{release();await app.close();});
 const long=base.replace('1970-01-01T00:15:00Z','1970-02-02T00:00:00Z').replace('resolution=raw','resolution=hourly');
 const first=app.inject(long).then(response=>response);
 try{
  await started;
  const busy=await app.inject(long+'&units=us');
  assert.equal(busy.statusCode,503,busy.body);
  assert.equal(busy.headers['retry-after'],'5');
  assert.equal(busy.json().error.code,'UPSTREAM_UNAVAILABLE');
  assert.equal(scans,1);
  const raw=await app.inject(base);
  assert.equal(raw.statusCode,200,raw.body);
 }finally{release();}
 const completed=await first;
 assert.equal(completed.statusCode,200,completed.body);
 const failure=await app.inject(long);
 assert.equal(failure.statusCode,503,failure.body);
 const recovered=await app.inject(long);
 assert.equal(recovered.statusCode,200,recovered.body);
 assert.equal(scans,3);
});

test('history budget stops paging and discards results after deadline; later requests recover',async t=>{
 let clock=0,scans=0,expire=true;
 const app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false,coerceTypes:false}}});
 registerHistoryRoute(app,{...reader,historyPage:async()=>{
  scans++;
  if(expire)clock+=20000;
  return [sample];
 }},undefined,()=>clock);
 t.after(()=>app.close());
 const long=base.replace('1970-01-01T00:15:00Z','1970-02-02T00:00:00Z').replace('resolution=raw','resolution=hourly');
 const timedOut=await app.inject(long);
 assert.equal(timedOut.statusCode,503,timedOut.body);
 assert.equal(timedOut.json().error.code,'UPSTREAM_UNAVAILABLE');
 assert.equal(scans,1);
 expire=false;
 const recovered=await app.inject(long);
 assert.equal(recovered.statusCode,200,recovered.body);
 assert.equal(scans,2);
});

test('identical long historical requests share one scan and independent response ETags',async t=>{
 let release!:()=>void,entered!:()=>void,scans=0;
 const blocker=new Promise<void>(resolve=>{release=resolve;});
 const beginning=new Promise<void>(resolve=>{entered=resolve;});
 const app=buildApp({...reader,historyPage:async()=>{scans++;entered();await blocker;return [sample];}});
 t.after(async()=>{release();await app.close();});
 const url=base.replace('1970-01-01T00:15:00Z','1970-02-02T00:00:00Z').replace('resolution=raw','resolution=hourly');
 const first=app.inject(url).then(x=>x);await beginning;
 const second=app.inject(url).then(x=>x);
 await new Promise(resolve=>setImmediate(resolve));release();
 const [a,b]=await Promise.all([first,second]);
 assert.equal(a.statusCode,200,a.body);assert.equal(b.statusCode,200,b.body);
 assert.deepEqual(a.json(),b.json());assert.equal(a.headers.etag,b.headers.etag);assert.equal(scans,1);
});

test('real HTTP disconnect leaves a joined historical request alive and readiness responsive',{timeout:10000},async t=>{
 let scans=0,release!:()=>void,entered!:()=>void,secondEntered!:()=>void,requests=0;
 const blocker=new Promise<void>(r=>{release=r;}),firstRead=new Promise<void>(r=>{entered=r;}),secondHook=new Promise<void>(r=>{secondEntered=r;});
 const app=buildApp({...reader,historyPage:async()=>{scans++;entered();await blocker;return [sample];}});
 app.addHook('preHandler',async(req)=>{if(req.url.startsWith('/api/v1/history')&&++requests===2)secondEntered();});
 const origin=await app.listen({host:'127.0.0.1',port:0});t.after(async()=>{release();await app.close();});
 const url=origin+base.replace('1970-01-01T00:15:00Z','1970-02-02T00:00:00Z').replace('resolution=raw','resolution=hourly');
 const controller=new AbortController();
 const first=get(url,{signal:controller.signal},res=>res.resume());first.on('error',()=>{});
 await firstRead;
 const second=fetch(url).then(async response=>({status:response.status,body:await response.json()}));
 await secondHook;
 // The preHandler completes before the route joins; allow the server handler to run.
 await new Promise(resolve=>setImmediate(resolve));
 controller.abort();
 const ready=await fetch(origin+'/api/v1/readyz');assert.equal(ready.status,200);await ready.text();
 release();
 const result=await second;assert.equal(result.status,200);assert.equal(result.body.resolution,'hourly');assert.equal(scans,1);
});
