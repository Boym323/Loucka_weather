import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForCameraDeployment} from '../scripts/camera-deployment-gate.mjs';
const expected='a'.repeat(40),old='b'.repeat(40),other='c'.repeat(40);
function fixture(values){
 let time=0,calls=0;
 const readCommit=async()=>{const value=values[Math.min(calls++,values.length-1)];if(value instanceof Error)throw value;return value;};
 const options={readCommit,now:()=>time,sleep:async ms=>{time+=ms;},timeoutMs:30,pollMs:10};
 return {options,calls:()=>calls,time:()=>time};
}
test('camera gate waits for the exact pushed SHA despite stale or unavailable metadata',async()=>{
 const f=fixture([old,new Error('offline'),expected]);
 assert.equal(await waitForCameraDeployment({...f.options,expected}),expected);
 assert.equal(f.calls(),3);assert.equal(f.time(),20);
});
test('camera gate fails closed for stale and unrelated revisions',async()=>{
 const f=fixture([old,other]);
 await assert.rejects(waitForCameraDeployment({...f.options,expected}),/not available within gate deadline/);
 assert.equal(f.calls(),3);assert.equal(f.time(),30);
});
test('manual and PR playback only records the current valid SHA without waiting',async()=>{
 const f=fixture([old,expected]);
 assert.equal(await waitForCameraDeployment(f.options),old);
 assert.equal(f.calls(),1);
 const bad=fixture(['invalid']);
 await assert.rejects(waitForCameraDeployment(bad.options),/Invalid DEV commit/);
 await assert.rejects(waitForCameraDeployment({...f.options,expected:'invalid'}),/Invalid expected/);
});
test('matching metadata arriving after deadline is not accepted',async()=>{
 let time=0;
 await assert.rejects(waitForCameraDeployment({expected,now:()=>time,sleep:async ms=>{time+=ms;},
  timeoutMs:30,pollMs:10,readCommit:async()=>{time=31;return expected;}}),/not available within gate deadline/);
});
