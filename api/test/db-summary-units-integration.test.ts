/** Explicit daily source units against a mixed raw archive, CI fixture only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import mariadb from 'mariadb';
import {createMariaDbReader} from '../src/db.js';
import {aggregateSummaryRows} from '../src/daily-statistics.js';
const allowed=process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&process.env.WEATHER_TEST_LOCAL_FIXTURE==='YES';
test('attested summary units are independent of mixed raw archive units',{skip:!allowed,timeout:30000},async t=>{
 const admin=mariadb.createPool({host:'127.0.0.1',port:3306,user:'root',password:'root',connectionLimit:1});t.after(()=>admin.end());
 const schema='weather_summary_ci_fixture';
 await admin.query('CREATE DATABASE IF NOT EXISTS weather_summary_ci_fixture');
 await admin.query('CREATE TABLE IF NOT EXISTS weather_summary_ci_fixture.archive(dateTime INT PRIMARY KEY, usUnits INT)');
 await admin.query('DELETE FROM weather_summary_ci_fixture.archive');
 await admin.query('INSERT INTO weather_summary_ci_fixture.archive VALUES (300,1),(600,17)');
 for(const table of ['archive_day_outTemp','archive_day_wind','archive_day_rain']){
  await admin.query('CREATE TABLE IF NOT EXISTS weather_summary_ci_fixture.'+table+'(dateTime INT PRIMARY KEY,min DOUBLE,mintime INT,max DOUBLE,maxtime INT,sum DOUBLE,count INT,wsum DOUBLE,sumtime DOUBLE)');
  await admin.query('DELETE FROM weather_summary_ci_fixture.'+table);
 }
 await admin.query("CREATE USER IF NOT EXISTS 'weather_summary_reader'@'%' IDENTIFIED BY 'fixture_only'");
 await admin.query("GRANT SELECT ON weather_summary_ci_fixture.* TO 'weather_summary_reader'@'%'");
 const keys=['WEATHER_STAGING_ENABLED','WEATHER_DB_HOST','WEATHER_DB_PORT','WEATHER_DB_SCHEMA','WEATHER_DB_USER','WEATHER_DB_PASSWORD','WEATHER_DB_SUMMARY_US_UNITS','WEATHER_DB_SUMMARY_UNITS_REQUIRED'] as const;
 const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));t.after(()=>{for(const k of keys){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}});
 Object.assign(process.env,{WEATHER_STAGING_ENABLED:'YES',WEATHER_DB_HOST:'127.0.0.1',WEATHER_DB_PORT:'3306',WEATHER_DB_SCHEMA:schema,
  WEATHER_DB_USER:'weather_summary_reader',WEATHER_DB_PASSWORD:'fixture_only',WEATHER_DB_SUMMARY_UNITS_REQUIRED:'YES'});
 for(const [usUnits,temp,wind,rain] of [[1,50,10/.44704,10/25.4],[16,10,36,1],[17,10,10,10]] as const){
  for(const [table,value] of [['archive_day_outTemp',temp],['archive_day_wind',wind],['archive_day_rain',rain]] as const){
   await admin.query('DELETE FROM weather_summary_ci_fixture.'+table);
   await admin.query('INSERT INTO weather_summary_ci_fixture.'+table+' VALUES (0,?,300,?,600,?,2,?,600)',[value,value,value,Number(value)*600]);
  }
  process.env.WEATHER_DB_SUMMARY_US_UNITS=String(usUnits);
  const reader=createMariaDbReader();
  try{
   for(const [metric,aggregation] of [['outTemp','mean'],['windSpeed','mean'],['rain','sum']] as const){
    const rows=await reader.dailySummaries!(metric,0,86400,10);assert.equal(rows.length,1);assert.equal(rows[0]?.usUnits,usUnits);
    assert.ok(Math.abs(aggregateSummaryRows(metric,aggregation,rows,'metricwx').value!-10)<1e-8);
   }
  }finally{await reader.close?.();}
 }
 delete process.env.WEATHER_DB_SUMMARY_US_UNITS;assert.throws(()=>createMariaDbReader(),/Attested daily summary units are required/);
});
