import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rename,symlink,unlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readArchiveRevisionMarker,configuredRevisionSource} from '../src/archive-revision-marker.js';
import {ArchiveObserver,LiveHub} from '../src/live.js';
test('operator marker is bounded, validated and does not follow symlinks',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'weather-revision-'));
 t.after(()=>rm(folder,{recursive:true,force:true}));
 const marker=join(folder,'revision'),replacement=join(folder,'replacement');
 assert.equal(await readArchiveRevisionMarker(marker),undefined);
 await writeFile(marker,'r-1\n');assert.equal(await readArchiveRevisionMarker(marker),'r-1');
 await writeFile(replacement,'r-2');await rename(replacement,marker);
 assert.equal(await readArchiveRevisionMarker(marker),'r-2');
 await writeFile(marker,'x'.repeat(257));assert.equal(await readArchiveRevisionMarker(marker),undefined);
 await writeFile(marker,'bad token');assert.equal(await readArchiveRevisionMarker(marker),undefined);
 await writeFile(replacement,'r-3');await unlink(marker);await symlink(replacement,marker);
 assert.equal(await readArchiveRevisionMarker(marker),undefined);
 assert.equal(configuredRevisionSource({}),undefined);
 assert.throws(()=>configuredRevisionSource({WEATHER_ARCHIVE_REVISION_FILE:'relative'}),/Invalid archive revision/);
});
test('explicit historical revision produces deduplicated reset without archive changes',async()=>{
 const hub=new LiveHub();let marker:string|undefined='r-1';const events:string[]=[];
 hub.subscribe(e=>{events.push(String(e.eventType));assert.equal(JSON.stringify(e).includes('r-1'),false);});
 const row={dateTime:1793519700,interval:5,usUnits:17,outTemp:0};
 const observer=new ArchiveObserver({latest:async()=>row,history:async()=>[],ping:async()=>{},
  archiveWindow:async()=>[row],archiveAfter:async()=>[]},hub,()=>new Date((row.dateTime+30)*1000),async()=>marker);
 const tick=async()=>{await observer.start();await observer.stop();};
 await tick();const first=hub.historicalDataRevision;
 await tick();assert.equal(hub.historicalDataRevision,first);
 marker=undefined;await tick();assert.equal(hub.historicalDataRevision,first);
 marker='r-2';await tick();assert.notEqual(hub.historicalDataRevision,first);
 assert.deepEqual(events,['reset','reset']);
});
