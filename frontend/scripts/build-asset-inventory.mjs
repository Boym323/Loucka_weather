/**
 * Offline build inventory. Compressed sizes are gzip estimates, not network
 * transfer; direct HTML references exclude transitive and dynamic imports.
 */
import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';

const origin='https://build.invalid';
const slash=p=>p.split(sep).join('/');
const typeOf=p=>/\.m?js$/i.test(p)?'js':/\.css$/i.test(p)?'css':null;
const size=buffer=>({rawBytes:buffer.byteLength,gzipBytes:gzipSync(buffer,{level:6}).byteLength});
async function walk(dir){
 const entries=await readdir(dir,{withFileTypes:true});
 const files=[];
 for(const entry of entries){
  const path=join(dir,entry.name);
  if(entry.isDirectory())files.push(...await walk(path));
  else if(entry.isFile())files.push(path);
 }
 return files.sort();
}
/** Generated Astro HTML only; never fetch or resolve external resources. */
export function directAssetPaths(html,route='/'){
 const refs=new Set();
 for(const match of html.matchAll(/<(script|link)\b[^>]*>/gi)){
  const kind=match[1].toLowerCase();
  const attrs=new Map([...match[0].matchAll(/\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
   .map(m=>[m[1].toLowerCase(),m[2]??m[3]??m[4]]));
  if(kind==='link'){
   const rel=(attrs.get('rel')??'').toLowerCase().split(/\s+/);
   if(!rel.includes('stylesheet')&&!rel.includes('modulepreload')&&
    !(rel.includes('preload')&&['script','style'].includes(attrs.get('as'))))continue;
  }
  const value=attrs.get(kind==='script'?'src':'href');
  if(!value)continue;
  try{
   const url=new URL(value,origin+route);
   if(url.origin===origin&&url.pathname.startsWith('/_astro/')&&typeOf(url.pathname))
    refs.add(url.pathname);
  }catch{/* Invalid local reference is not an external request. */}
 }
 return [...refs].sort();
}
const emptyTotals=()=>({js:{files:0,rawBytes:0,gzipBytes:0},css:{files:0,rawBytes:0,gzipBytes:0}});
function totals(assets){
 const out=emptyTotals();
 for(const asset of assets){
  const row=out[asset.type];
  row.files++;row.rawBytes+=asset.rawBytes;row.gzipBytes+=asset.gzipBytes;
 }
 return out;
}
export async function inventoryBuild(dist){
 const files=await walk(dist),assets=[],routes=[];
 for(const file of files){
  const path='/'+slash(relative(dist,file)),type=typeOf(path);
  if(type&&path.startsWith('/_astro/'))assets.push({path,type,...size(await readFile(file))});
 }
 const byPath=new Map(assets.map(asset=>[asset.path,asset]));
 for(const file of files){
  const path=slash(relative(dist,file));
  if(!/(^|\/)index\.html$/.test(path))continue;
  const route='/'+path.replace(/index\.html$/,'');
  const html=await readFile(file),refs=directAssetPaths(html.toString('utf8'),route);
  const missing=refs.filter(ref=>!byPath.has(ref));
  if(missing.length)throw Error('Missing emitted asset on '+route+': '+missing.join(', '));
  routes.push({route,html:size(html),directAssets:refs,directTotals:totals(refs.map(ref=>byPath.get(ref)))});
 }
 if(!routes.length||!assets.length)throw Error('No static routes or emitted assets found');
 return {schemaVersion:1,method:'offline gzip level 6; direct HTML references only; no transitive imports, runtime or transfer measurements',
  totals:totals(assets),assets:assets.sort((a,b)=>b.rawBytes-a.rawBytes||a.path.localeCompare(b.path)),routes};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const report=await inventoryBuild(resolve('dist'));
 await mkdir('test-results',{recursive:true});
 await writeFile('test-results/build-assets.json',JSON.stringify(report,null,2)+'\n');
 console.log('BUILD ASSET TOTALS',JSON.stringify(report.totals));
 for(const route of report.routes)console.log('BUILD ASSET ROUTE',JSON.stringify({route:route.route,html:route.html,directTotals:route.directTotals}));
 for(const asset of report.assets.slice(0,10))console.log('BUILD ASSET TOP',JSON.stringify(asset));
}
