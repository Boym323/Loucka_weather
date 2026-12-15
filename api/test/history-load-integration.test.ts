/** Synthetic 45-day, 5-minute archive; no actual observations or external server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import mariadb from 'mariadb';
import {metricNames} from '../src/metrics.js';
import {buildApp} from '../src/app.js';
import {createMariaDbReader} from '../src/db.js';
const allowed=process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&process.env.WEATHER_TEST_LOCAL_FIXTURE==='YES';
test('45-day synthetic archive: paged history, coalescing, readiness and actual current reads',{skip:!allowed,timeout:60000},async t=>{
 const admin=mariadb.createPool({host:'127.0.0.1',port:3306,user:'root',password:'root',connectionLimit:1});t.after(()=>admin.end());
 const schema='weather_history_load_ci_fixture',start=Date.parse('2026-09-01T00:00:00Z')/1000,days=45,end=start+days*86400;
 await admin.query('CREATE DATABASE IF NOT EXISTS weather_history_load_ci_fixture');
 const cols=metricNames.map(x=>'\x60'+x+'\x60 DOUBLE NULL').join(', ');
 await admin.query('CREATE TABLE IF NOT EXISTS weather_history_load_ci_fixture.archive(dateTime INT PRIMARY KEY, usUnits INT, \x60interval\x60 INT, '+cols+')');
 await admin.query('DELETE FROM weather_history_load_ci_fixture.archive');
 for(let offset=0;offset<days*288;offset+=500){
  const count=Math.min(500,days*288-offset);
  const rows=Array.from({length:count},(_,i)=>[start+(offset+i+1)*300,17,5,(offset+i)%24===0?null:10+(offset+i)%7]);
  await admin.batch('INSERT INTO weather_history_load_ci_fixture.archive(dateTime,usUnits,\x60interval\x60,outTemp) VALUES (?,?,?,?)',rows);
 }
 await admin.query("CREATE USER IF NOT EXISTS 'weather_history_load_reader'@'%' IDENTIFIED BY 'fixture_only'");
 await admin.query("GRANT SELECT ON weather_history_load_ci_fixture.* TO 'weather_history_load_reader'@'%'");
 const keys=['WEATHER_STAGING_ENABLED','WEATHER_DB_HOST','WEATHER_DB_PORT','WEATHER_DB_SCHEMA','WEATHER_DB_USER','WEATHER_DB_PASSWORD'] as const;
 const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));t.after(()=>{for(const k of keys){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}});
 Object.assign(process.env,{WEATHER_STAGING_ENABLED:'YES',WEATHER_DB_HOST:'127.0.0.1',WEATHER_DB_PORT:'3306',WEATHER_DB_SCHEMA:schema,WEATHER_DB_USER:'weather_history_load_reader',WEATHER_DB_PASSWORD:'fixture_only'});
 const reader=createMariaDbReader();let scans=0,entered!:()=>void,release!:()=>void;
 const beginning=new Promise<void>(r=>{entered=r;}),blocker=new Promise<void>(r=>{release=r;});
 const actual=reader.historyPage!.bind(reader);
 reader.historyPage=async(...args)=>{if(++scans===1){entered();await blocker;}return actual(...args);};
 const app=buildApp(reader,()=>new Date(end*1000));t.after(async()=>{release();await app.close();await reader.close?.();});
 const url='/api/v1/history?metric=outTemp&resolution=hourly&limit=2000&from='+encodeURIComponent(new Date(start*1000).toISOString())+'&to='+encodeURIComponent(new Date(end*1000).toISOString());
 const first=app.inject(url).then(x=>x);await beginning;
 const second=app.inject(url).then(x=>x);
 const timings:number[]=[];
 for(let i=0;i<10;i++){
  const ts=performance.now();const [ready,current]=await Promise.all([app.inject('/api/v1/readyz'),app.inject('/api/v1/current')]);
  assert.equal(ready.statusCode,200);assert.equal(current.statusCode,200);timings.push(performance.now()-ts);
 }
 const other=await app.inject(url+'&units=us');assert.equal(other.statusCode,503);
 release();
 const [a,b]=await Promise.all([first,second]);assert.equal(a.statusCode,200,a.body);assert.equal(b.statusCode,200,b.body);
 assert.deepEqual(a.json(),b.json());assert.equal(a.json().count,days*24);assert.equal(scans,Math.ceil(days*288/5000));
 timings.sort((a,b)=>a-b);
 console.info(JSON.stringify({event:'synthetic_history_load_fixture',rows:days*288,pages:scans,samples:timings.length,p95CurrentAndReadyMs:timings[Math.ceil(timings.length*.95)-1],rssMiB:process.memoryUsage().rss/1048576}));
});
