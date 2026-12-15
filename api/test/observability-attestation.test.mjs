import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateObservability} from '../scripts/observability-attestation-lib.mjs';
const diagnostic=category=>JSON.stringify({event:'weather_api_diagnostic',category,total:1,suppressed:0,private:'DO_NOT_PRINT'});
const http=JSON.stringify({event:'weather_api_http_window',count:1,ok:1,clientError:0,serverError:0,other:0,meanMs:1,maxMs:2,sseSubscribers:0});
const bulk=JSON.stringify({event:'weather_api_bulk_window',count:1,ok:1,failed:0,rejected:0,meanWaitMs:1,meanElapsedMs:2,maxWaitMs:1,maxElapsedMs:2,bulkRunning:0,bulkQueued:0,poolActive:0,poolQueued:0});
test('bounded diagnostic evidence distinguishes absent optional sources and no traffic',()=>{
 const result=evaluateObservability([diagnostic('archive_poll_ok'),diagnostic('climate_cache_miss'),http,bulk]);
 assert.equal(result.status,'pass');assert.equal(result.checks.gateway,null);
 const optional=evaluateObservability([diagnostic('archive_poll_ok'),http,bulk],{gateway:true,marker:true});
 assert.equal(optional.status,'partial');assert.deepEqual(optional.missing,['cache','gateway','marker']);
 assert.equal(JSON.stringify(result).includes('DO_NOT_PRINT'),false);
});
test('unknown categories and malformed known event records fail without logging content',()=>{
 const bad=evaluateObservability([diagnostic('PRIVATE_FIXTURE_SECRET'),'ordinary line',JSON.stringify({event:'weather_api_http_window',count:1})]);
 assert.equal(bad.status,'invalid');assert.equal(bad.invalidRecords,2);assert.equal(JSON.stringify(bad).includes('PRIVATE_FIXTURE_SECRET'),false);
});
