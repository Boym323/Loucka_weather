import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {directAssetPaths,inventoryBuild} from '../scripts/build-asset-inventory.mjs';

test('direct build references exclude external, duplicate and unrelated assets',()=>{
 const html='<script type="module" src="/_astro/main.js"></script>'+
  '<link href="/_astro/main.js?x=1" rel="modulepreload">'+
  '<link rel="stylesheet" href="../_astro/style.css">'+
  '<link rel="preload" as="image" href="/_astro/no.js">'+
  '<script src="https://other.invalid/_astro/external.js"></script>'+
  '<script data-src="/_astro/not-loaded.js"></script>';
 assert.deepEqual(directAssetPaths(html,'/grafy/'),['/_astro/main.js','/_astro/style.css']);
});
test('offline inventory separates direct route assets and all emitted chunks',async()=>{
 const root=await mkdtemp(join(tmpdir(),'loucka-assets-'));
 try{
  await mkdir(join(root,'_astro'));await mkdir(join(root,'grafy'));
  await writeFile(join(root,'_astro','main.js'),'let a=1;');
  await writeFile(join(root,'_astro','lazy.js'),'export const chart=2;');
  await writeFile(join(root,'_astro','style.css'),'body{margin:0}');
  await writeFile(join(root,'index.html'),'<link rel="stylesheet" href="/_astro/style.css">');
  await writeFile(join(root,'grafy','index.html'),'<script type="module" src="/_astro/main.js"></script>');
  const report=await inventoryBuild(root);
  assert.equal(report.totals.js.files,2);assert.equal(report.totals.css.files,1);
  const graph=report.routes.find(r=>r.route==='/grafy/');
  assert.equal(graph.directTotals.js.files,1);assert.equal(graph.directTotals.js.rawBytes,8);
  assert.equal(graph.directTotals.css.files,0);assert.ok(graph.directTotals.js.gzipBytes>0);
  assert.deepEqual(report.routes.find(r=>r.route==='/').directAssets,['/_astro/style.css']);
  await writeFile(join(root,'index.html'),'<script src="/_astro/missing.js"></script>');
  await assert.rejects(inventoryBuild(root),/Missing emitted asset/);
 }finally{await rm(root,{recursive:true,force:true});}
});
