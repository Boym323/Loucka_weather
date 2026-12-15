import test from 'node:test';
import assert from 'node:assert/strict';
import mariadb from 'mariadb';
import {databaseQueryTimeout} from '../src/db.js';
test('query timeout has a nonzero bounded default and validates configuration',()=>{
 assert.equal(databaseQueryTimeout({}),10000);
 for(const n of [100,5000,60000])assert.equal(databaseQueryTimeout({WEATHER_DB_QUERY_TIMEOUT_MS:String(n)}),n);
 for(const n of ['','0','99','-1','60001','NaN','1.5','Infinity',' 100 '])
  assert.throws(()=>databaseQueryTimeout({WEATHER_DB_QUERY_TIMEOUT_MS:n}),/Invalid database query timeout/);
});
const allowed=process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&process.env.WEATHER_TEST_LOCAL_FIXTURE==='YES';
test('isolated MariaDB interrupts a timed out statement and reuses the pool',{skip:!allowed,timeout:10000},async t=>{
 const pool=mariadb.createPool({host:'127.0.0.1',port:3306,user:'root',password:'root',connectionLimit:1,
  queryTimeout:databaseQueryTimeout({WEATHER_DB_QUERY_TIMEOUT_MS:'100'})});
 t.after(()=>pool.end());
 await assert.rejects(pool.query('SELECT SLEEP(2) AS waited'));
 const rows=await pool.query('SELECT 1 AS ok');
 assert.equal(Number(rows[0].ok),1);
});

test('isolated two-slot pool keeps a quick read available during a bulk statement and expires queue',{skip:!allowed,timeout:10000},async t=>{
 const {BoundedQueryLane}=await import('../src/bounded-query-lane.js');
 const pool=mariadb.createPool({host:'127.0.0.1',port:3306,user:'root',password:'root',connectionLimit:2,queryTimeout:4000});
 t.after(()=>pool.end());
 const [one,two]=await Promise.all([pool.getConnection(),pool.getConnection()]);one.release();two.release();
 const lane=new BoundedQueryLane(2,50);let started!:()=>void;
 const beginning=new Promise<void>(resolve=>{started=resolve;});
 const bulk=lane.run(()=>{const work=pool.query('SELECT SLEEP(1.5) AS waited');started();return work;});
 await beginning;
 const queued=assert.rejects(lane.run(()=>pool.query('SELECT 2')),/deadline/);
 const timings:number[]=[];
 const quick=(async()=>{for(let i=0;i<10;i++){const start=performance.now();const rows=await pool.query('SELECT 1 AS ok');assert.equal(Number(rows[0].ok),1);timings.push(performance.now()-start);}})();
 assert.equal(await Promise.race([quick.then(()=> 'quick'),bulk.then(()=> 'bulk')]),'quick');
 await queued;await bulk;assert.equal(lane.queued,0);
 timings.sort((a,b)=>a-b);
 console.info(JSON.stringify({event:'isolated_bulk_lane_fixture',samples:timings.length,p95Ms:timings[Math.ceil(timings.length*.95)-1],rssMiB:process.memoryUsage().rss/1048576}));
});
