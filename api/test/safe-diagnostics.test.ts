import test from 'node:test';
import assert from 'node:assert/strict';
import {SafeDiagnostics} from '../src/safe-diagnostics.js';
import {buildApp} from '../src/app.js';
test('diagnostic logs are bounded and contain only fixed categories and counters',()=>{
 let time=0;const lines:string[]=[];
 const d=new SafeDiagnostics(true,()=>time,line=>lines.push(line),100);
 d.record('http_5xx');d.record('http_5xx');d.record('http_5xx');
 assert.equal(lines.length,1);
 time=100;d.record('http_5xx');d.record('archive_poll_recovered');
 assert.equal(lines.length,3);
 assert.deepEqual(JSON.parse(lines[1]!),{event:'weather_api_diagnostic',category:'http_5xx',total:4,suppressed:2});
 const disabled=new SafeDiagnostics(false,()=>time,line=>lines.push(line));
 disabled.record('http_5xx');assert.equal(lines.length,3);
 assert.doesNotThrow(()=>new SafeDiagnostics(true,()=>time,()=>{throw Error('sink failure');}).record('http_5xx'));
});
test('public 503 remains generic and opt-in diagnostics do not log private upstream errors',async t=>{
 const old=process.env.WEATHER_API_DIAGNOSTICS;
 process.env.WEATHER_API_DIAGNOSTICS='YES';
 t.after(()=>{if(old===undefined)delete process.env.WEATHER_API_DIAGNOSTICS;else process.env.WEATHER_API_DIAGNOSTICS=old;});
 const lines:string[]=[],warn=console.warn;
 console.warn=(...args:unknown[])=>{lines.push(args.map(String).join(' '));};
 t.after(()=>{console.warn=warn;});
 const app=buildApp({latest:async()=>{throw Error('PRIVATE_FIXTURE_SECRET');},history:async()=>[],ping:async()=>{}});
 t.after(()=>app.close());
 const result=await app.inject('/api/v1/current');
 assert.equal(result.statusCode,503);
 assert.ok(lines.some(line=>line.includes('http_5xx')));
 assert.equal(lines.join('').includes('PRIVATE_FIXTURE_SECRET'),false);
 assert.equal(result.body.includes('PRIVATE_FIXTURE_SECRET'),false);
});

test('HTTP diagnostics aggregate numeric latency and fixed status classes only',()=>{
 let time=0;const lines:string[]=[];
 const d=new SafeDiagnostics(true,()=>time,line=>lines.push(line),100);
 d.observeHttp(200,2,1);d.observeHttp(400,4,2);d.observeHttp(503,8,2);
 time=100;d.observeHttp(200,6,3);
 assert.deepEqual(JSON.parse(lines[1]!),{event:'weather_api_http_window',count:3,ok:1,clientError:1,serverError:1,other:0,meanMs:6,maxMs:8,sseSubscribers:3});
});
test('gateway and marker diagnostics report failures and recovery without leaking paths or tokens',async t=>{
 const {GatewayObserver}=await import('../src/gateway.js');
 const {ArchiveObserver,LiveHub}=await import('../src/live.js');
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const folder=await mkdtemp(join(tmpdir(),'weather-private-fixture-'));
 t.after(()=>rm(folder,{recursive:true,force:true}));
 const file=join(folder,'PRIVATE_FIXTURE_SECRET'),lines:string[]=[];
 const d=new SafeDiagnostics(true,()=>0,line=>lines.push(line));
 const hub=new LiveHub(),now=new Date('2026-11-02T12:00:00Z');
 const gw=new GatewayObserver(hub,file,()=>now,d);
 await gw.poll();await writeFile(file,JSON.stringify({schemaVersion:'1',source:'ecowitt_gw3000_custom',
  stationType:'GW3000',receivedAt:now.toISOString(),observedAt:now.toISOString(),units:'metricwx',
  readings:{outTemp:0,outHumidity:0,windSpeed:0}}));await gw.poll();
 let marker:string|undefined;
 const observer=new ArchiveObserver({latest:async()=>null,history:async()=>[],ping:async()=>{},
  archiveWindow:async()=>[],archiveAfter:async()=>[]},hub,()=>now,async()=>marker,d);
 await observer.start();await observer.stop();marker='PRIVATE_FIXTURE_SECRET';await observer.start();await observer.stop();
 for(const category of ['gateway_poll_failed','gateway_poll_recovered','gateway_poll_ok','revision_marker_failed','revision_marker_recovered','revision_marker_ok','archive_poll_ok'])
  assert.ok(lines.some(line=>line.includes(category)),category);
 assert.equal(lines.join('').includes('PRIVATE_FIXTURE_SECRET'),false);
});

test('bulk and climate cache telemetry only accepts bounded numeric values and fixed categories',async()=>{
 const {BoundedRefreshCache}=await import('../src/bounded-refresh-cache.js');
 let now=0;const lines:string[]=[];
 const d=new SafeDiagnostics(true,()=>now,line=>lines.push(line),100);
 d.observeBulk({outcome:'ok',waitMs:2,elapsedMs:10,bulkRunning:1,bulkQueued:3,poolActive:2,poolQueued:0});
 d.observeBulk({outcome:'rejected',waitMs:3,elapsedMs:3,bulkRunning:1,bulkQueued:12,poolActive:2,poolQueued:1});
 now=100;d.observeBulk({outcome:'failed',waitMs:1,elapsedMs:9,bulkRunning:0,bulkQueued:0,poolActive:1,poolQueued:0});
 const metrics=JSON.parse(lines[1]!);assert.equal(metrics.event,'weather_api_bulk_window');assert.equal(metrics.rejected,1);assert.equal(metrics.failed,1);assert.equal(metrics.maxBulkQueued,12);
 const cache=new BoundedRefreshCache<number>(1,1000,()=>now,event=>d.record(event));
 await cache.get('PRIVATE_FIXTURE_SECRET',async()=>42);await cache.get('PRIVATE_FIXTURE_SECRET',async()=>99);
 assert.ok(lines.some(x=>x.includes('climate_cache_hit')));assert.ok(lines.some(x=>x.includes('climate_cache_miss')));
 assert.equal(lines.join('').includes('PRIVATE_FIXTURE_SECRET'),false);
});
