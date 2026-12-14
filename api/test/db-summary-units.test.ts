import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredSummaryUnits} from '../src/db.js';
test('explicit daily-summary source units support only verified WeeWX modes',()=>{
 assert.equal(configuredSummaryUnits({}),undefined);
 for(const u of ['1','16','17'])assert.equal(configuredSummaryUnits({WEATHER_DB_SUMMARY_US_UNITS:u}),Number(u));
 for(const u of ['','0','15','18','metricwx',' 16 ','16.0'])
  assert.throws(()=>configuredSummaryUnits({WEATHER_DB_SUMMARY_US_UNITS:u}),/Invalid daily summary units/);
});
test('strict policy refuses unconfigured units instead of inferring from raw archive',()=>{
 assert.throws(()=>configuredSummaryUnits({WEATHER_DB_SUMMARY_UNITS_REQUIRED:'YES'}),/Attested daily summary units are required/);
 assert.equal(configuredSummaryUnits({WEATHER_DB_SUMMARY_UNITS_REQUIRED:'YES',WEATHER_DB_SUMMARY_US_UNITS:'16'}),16);
 assert.throws(()=>configuredSummaryUnits({WEATHER_DB_SUMMARY_UNITS_REQUIRED:'invalid'}),/Invalid daily summary units policy/);
});
