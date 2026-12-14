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
