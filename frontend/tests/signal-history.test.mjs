import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSignalHistory,signalSegments,signalSummary} from '../src/shared/domain/signal-history.ts';
const rows=[
 {dateTime:300,interval:5,values:[-96,0]},
 {dateTime:600,interval:5,values:[-96,null]},
 {dateTime:900,interval:5,values:[null,2]},
 {dateTime:1800,interval:5,values:[-91,4]},
 {dateTime:2100,interval:5,values:[-92,null]}
];
test('technical curves break on missing cells and uncovered time; zero is real',()=>{
 assert.deepEqual(signalSegments(rows,0),[[[300,-96],[600,-96]],[[1800,-91],[2100,-92]]]);
 assert.deepEqual(signalSegments(rows,1),[[[300,0]],[[900,2]],[[1800,4]]]);
 assert.deepEqual(signalSummary(rows,1),{count:3,min:0,max:4,last:4,lastAt:1800,latest:null});
});
test('technical API guard rejects invented columns, wrong source, time disorder and nonnumeric values',()=>{
 const data={schemaVersion:'1',source:'weewx_archive',receiver:'GW3000',unit:'raw',hours:6,
  fromExclusive:0,toInclusive:21600,columns:['ws80_rssi','ws80_sig'],rows};
 assert.equal(parseSignalHistory(data,6),data);
 for(const changed of [{columns:['unknown','ws80_sig']},{receiver:'GW1000'},
  {rows:[rows[1],rows[0]]},{rows:[{...rows[0],values:[-96,'0']}]},{hours:24}]){
  assert.throws(()=>parseSignalHistory({...data,...changed},6));
 }
});
