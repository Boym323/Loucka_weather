/** Browser fixture only; no calls to live weather services. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin=process.env.LOCAL_PREVIEW_URL||'http://127.0.0.1:4321/';
const browser=await chromium.launch({headless:true});
const to=1795947600;
const evidence=[['ws80','windSpeed','measurement'],['wh26','wh26_rssi','rssi'],['wh31_ch1','wh31_ch1_sig','signal'],['wh31_ch2','wh31_ch2_sig','signal'],['wh40','wh40_rssi','rssi'],['wh41_ch1','wh41_ch1_rssi','rssi'],['wh51_ch1','wh51_ch1_sig','signal'],['wh57','wh57_rssi','rssi']];
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900}});
  let analysisRequests=0,signalRequests=0;
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   const json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   if(u.pathname==='/api/v1/diagnostics/sensors/analysis'){
    analysisRequests++;
    return json({schemaVersion:'1',receiver:'GW3000',source:'weewx_archive',method:'archive_interval_coverage',toInclusive:to,
     periods:[24,168,720].map(hours=>({hours,fromExclusive:to-hours*3600,sensors:evidence.map(([id,column,kind])=>({
      id,column,kind,channelAvailable:true,availableSeconds:hours*3600-300,missingSeconds:300,unknownSeconds:0,
      bins:Array.from({length:hours},(_,i)=>i===0?[3300,300,0]:[3600,0,0]),gapCount:1,
      recentGaps:[{start:to-hours*3600,end:to-hours*3600+300,state:'missing'}]})),
      correlations:[{column:'ws80_rssi',gate:'windSpeed',temperature:{n:40,r:-0.4},humidity:{n:25,r:null}}]}))});
   }
   if(u.pathname==='/api/v1/diagnostics/signals/history'){
    signalRequests++;const hours=Number(u.searchParams.get('hours'));
    return json({schemaVersion:'1',source:'weewx_archive',receiver:'GW3000',unit:'raw',hours,fromExclusive:to-hours*3600,toInclusive:to,
     columns:['ws80_rssi','ws80_sig','ws80_batt'],rows:[{dateTime:to-300,interval:5,values:[-96,0,3.28]},{dateTime:to,interval:5,values:[-95,null,3.2]}]});
   }
   if(u.pathname.startsWith('/api/')||u.hostname!==new URL(origin).hostname)return route.fulfill({status:404,body:''});
   return route.continue();
  });
  const page=await context.newPage();
  await page.goto(new URL('/senzory/',origin).href);
  await page.locator('[data-sensor-analysis]').waitFor({state:'attached'});
  assert.equal(analysisRequests,0);assert.equal(signalRequests,0);
  await page.locator('details.sensor-advanced-group').filter({has:page.locator('[data-sensor-analysis]')}).locator('summary').first().click();
  await page.locator('.analysis-timeline').first().waitFor();
  assert.equal(await page.locator('.analysis-timeline').count(),8);
  await page.locator('.signal-chart-card').filter({hasText:'WS80 · baterie'}).waitFor();
  assert.equal(await page.locator('[data-analysis-content] table').count(),2);
  await page.locator('[data-analysis-period]').selectOption('720');
  await page.locator('.analysis-timeline').first().waitFor();
  assert.equal(analysisRequests,1,'period switch must not refetch analysis');
  assert.equal(signalRequests,1);
  const bounds=await page.locator('[data-sensor-analysis]').evaluate(e=>({width:e.getBoundingClientRect().width,viewport:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert.ok(bounds.width<=bounds.viewport+1&&bounds.scroll<=bounds.viewport+1,JSON.stringify(bounds));
  await context.close();
 }
 console.log('Sensor diagnostics: mobile/desktop fixtures passed');
}finally{await browser.close();}
