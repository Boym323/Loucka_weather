/** TLS-only MariaDB fixture; never run against external databases. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import mariadb from 'mariadb';
import {buildApp} from '../src/app.js';
import {createMariaDbReader} from '../src/db.js';
import {resolveDatabaseTlsOptions} from '../src/db-tls.js';
const allowed=process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&process.env.WEATHER_TEST_TLS_FIXTURE==='YES';
test('verified TLS readiness, wrong or missing trust and explicit rollback policy',{skip:!allowed,timeout:30000},async t=>{
 const dir=join(process.env.RUNNER_TEMP!,'weather-db-tls');
 const ca=join(dir,'ca.pem'),wrong=join(dir,'wrong.pem');
 const ssl=resolveDatabaseTlsOptions({WEATHER_DB_TLS_REQUIRED:'YES',WEATHER_DB_TLS_CA_FILE:ca});
 const admin=mariadb.createPool({host:'127.0.0.1',port:3307,user:'root',password:'root',connectionLimit:1,ssl});
 t.after(()=>admin.end());
 await admin.query('CREATE DATABASE IF NOT EXISTS weather_tls_ci_fixture');
 await admin.query('CREATE TABLE IF NOT EXISTS weather_tls_ci_fixture.archive (dateTime INT PRIMARY KEY)');
 await admin.query("CREATE USER IF NOT EXISTS 'weather_tls_reader'@'%' IDENTIFIED BY 'fixture_only'");
 await admin.query("GRANT SELECT ON weather_tls_ci_fixture.* TO 'weather_tls_reader'@'%'");
 const keys=['WEATHER_STAGING_ENABLED','WEATHER_DB_HOST','WEATHER_DB_PORT','WEATHER_DB_SCHEMA','WEATHER_DB_USER','WEATHER_DB_PASSWORD','WEATHER_DB_TLS_REQUIRED','WEATHER_DB_TLS_MODE','WEATHER_DB_TLS_CA_FILE','WEATHER_DB_STRICT_READONLY'] as const;
 const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 t.after(()=>{for(const k of keys){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}});
 Object.assign(process.env,{WEATHER_STAGING_ENABLED:'YES',WEATHER_DB_HOST:'127.0.0.1',WEATHER_DB_PORT:'3307',WEATHER_DB_SCHEMA:'weather_tls_ci_fixture',
  WEATHER_DB_USER:'weather_tls_reader',WEATHER_DB_PASSWORD:'fixture_only',WEATHER_DB_TLS_REQUIRED:'YES',WEATHER_DB_TLS_MODE:'verify',WEATHER_DB_TLS_CA_FILE:ca,WEATHER_DB_STRICT_READONLY:'YES'});
 async function readiness(expected:number,label:string){
  const reader=createMariaDbReader();const app=buildApp(reader);
  try{
   const health=await app.inject('/api/v1/healthz');assert.equal(health.statusCode,200);
   const result=await app.inject('/api/v1/readyz');assert.equal(result.statusCode,expected,label+': '+result.body);
   if(expected===200)assert.equal(result.json().ready,true);
   else assert.equal(result.json().error.code,'UPSTREAM_UNAVAILABLE');
   assert.equal(result.body.includes('fixture_only'),false);
   assert.equal(result.body.includes(dir),false);
  }finally{await app.close();await reader.close?.();}
 }
 await readiness(200,'trusted CA');
 process.env.WEATHER_DB_TLS_CA_FILE=wrong;await readiness(503,'untrusted CA');
 delete process.env.WEATHER_DB_TLS_CA_FILE;await readiness(503,'missing CA trust');
 process.env.WEATHER_DB_TLS_CA_FILE=join(dir,'missing.pem');assert.throws(()=>createMariaDbReader(),/Cannot load trusted/);
 delete process.env.WEATHER_DB_TLS_CA_FILE;
 process.env.WEATHER_DB_TLS_MODE='off';assert.throws(()=>createMariaDbReader(),/required by deployment policy/);
 // MariaDB can negotiate opportunistic TLS in legacy mode. Do not equate omission of ssl options with a cleartext session.
 const enforced=await admin.query('SELECT @@require_secure_transport AS required');
 assert.equal(Number(enforced[0].required),1);
 const cipher=await admin.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");assert.ok(cipher[0].Value);
 process.env.WEATHER_DB_TLS_REQUIRED='YES';process.env.WEATHER_DB_TLS_MODE='verify';process.env.WEATHER_DB_TLS_CA_FILE=ca;
 await readiness(200,'restored trusted CA');
});
