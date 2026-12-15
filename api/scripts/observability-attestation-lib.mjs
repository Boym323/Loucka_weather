/** Local redacted evidence from bounded journal input. Never forwards raw logs. */
const CATEGORIES=new Set(['http_5xx','archive_poll_failed','archive_poll_recovered','archive_poll_ok',
 'gateway_poll_failed','gateway_poll_recovered','gateway_poll_ok','revision_marker_failed','revision_marker_recovered','revision_marker_ok',
 'climate_cache_hit','climate_cache_miss','climate_cache_join','climate_cache_reject','climate_cache_stale','climate_cache_failed']);
const numeric=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
export function evaluateObservability(lines,{gateway=false,marker=false}={}){
 const counts=Object.fromEntries([...CATEGORIES].map(k=>[k,0]));
 let httpWindows=0,bulkWindows=0,invalid=0;
 for(const line of lines){
  if(typeof line!=='string'||line.length>4096){invalid++;continue;}
  let row;try{row=JSON.parse(line);}catch{continue;}
  if(!row||typeof row!=='object')continue;
  if(row.event==='weather_api_diagnostic'){
   if(!CATEGORIES.has(row.category)||!numeric(row.total)||!numeric(row.suppressed)){invalid++;continue;}
   counts[row.category]++;
  }else if(row.event==='weather_api_http_window'){
   if(!['count','ok','clientError','serverError','other','meanMs','maxMs','sseSubscribers'].every(k=>numeric(row[k]))){invalid++;continue;}
   if(row.count!==row.ok+row.clientError+row.serverError+row.other){invalid++;continue;}httpWindows++;
  }else if(row.event==='weather_api_bulk_window'){
   if(!['count','ok','failed','rejected','meanWaitMs','meanElapsedMs','maxWaitMs','maxElapsedMs','bulkRunning','bulkQueued','poolActive','poolQueued'].every(k=>numeric(row[k]))){invalid++;continue;}
   if(row.count!==row.ok+row.failed+row.rejected){invalid++;continue;}bulkWindows++;
  }
 }
 const checks={archive:counts.archive_poll_ok>0,http:httpWindows>0,bulk:bulkWindows>0,
  cache:counts.climate_cache_hit+counts.climate_cache_miss>0,
  gateway:gateway?counts.gateway_poll_ok>0:null,marker:marker?counts.revision_marker_ok>0:null};
 const missing=Object.entries(checks).filter(([,v])=>v===false).map(([k])=>k);
 return {schemaVersion:'1',scope:'local_journal_window',status:invalid?'invalid':missing.length?'partial':'pass',
  checks,missing,httpWindows,bulkWindows,categoryRecords:counts,invalidRecords:invalid};
}
