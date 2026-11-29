import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSensorAnalysis} from '../src/shared/domain/sensor-analysis.ts';
const to=2592000;
const evidence=[['ws80','windSpeed','measurement'],['wh26','wh26_rssi','rssi'],['wh31_ch1','wh31_ch1_sig','signal'],['wh31_ch2','wh31_ch2_sig','signal'],['wh40','wh40_rssi','rssi'],['wh41_ch1','wh41_ch1_rssi','rssi'],['wh51_ch1','wh51_ch1_sig','signal'],['wh57','wh57_rssi','rssi']];
const fixture=()=>({schemaVersion:'1',receiver:'GW3000',source:'weewx_archive',method:'archive_interval_coverage',toInclusive:to,
 periods:[24,168,720].map(hours=>({hours,fromExclusive:to-hours*3600,sensors:evidence.map(([id,column,kind])=>({
  id,column,kind,channelAvailable:true,availableSeconds:hours*3600-300,missingSeconds:300,unknownSeconds:0,
  bins:Array.from({length:hours},(_,i)=>i===0?[3300,300,0]:[3600,0,0]),gapCount:1,
  recentGaps:[{start:to-hours*3600,end:to-hours*3600+300,state:'missing'}]})),
 correlations:[{column:'ws80_rssi',gate:'windSpeed',temperature:{n:30,r:-0.4},humidity:{n:25,r:null}}]}))});
test('availability response must reconcile hours, seconds, gaps and correlation sample sizes',()=>{
 const valid=fixture();assert.equal(parseSensorAnalysis(valid),valid);
 const broken=fixture();broken.periods[0].sensors[0].bins[0][0]=3600;assert.throws(()=>parseSensorAnalysis(broken));
 const wrong=fixture();wrong.periods[0].correlations[0].temperature.n=10;assert.throws(()=>parseSensorAnalysis(wrong));
 const duplicate=fixture();duplicate.periods[1].sensors[1].id='ws80';assert.throws(()=>parseSensorAnalysis(duplicate));
});
