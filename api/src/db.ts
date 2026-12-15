import mariadb from 'mariadb';
import {createSafeDiagnostics} from './safe-diagnostics.js';
import {BoundedQueryLane} from './bounded-query-lane.js';
import {strictReadOnlyPolicy,assertStrictReadOnly} from './db-grant-policy.js';
import {resolveDatabaseTlsOptions} from './db-tls.js';
import {metricNames} from './metrics.js';
import type {Metric} from './metrics.js';
import type {ArchiveReader,ArchiveRow,DailySummaryRow} from './store.js';
import {sensorMetricNames} from './sensor-evidence.js';
import {diagnosticHistoryColumns,signalHistoryLimit} from './signal-history.js';
import {analysisColumns,analysisRowLimit} from './sensor-analysis.js';
import {publiclySafeReading} from './units.js';

/** Explicitly attested units of the daily tables, not a conversion of raw rows.
 * Existing staging can retain legacy inference until the operator verifies units.
 */
export function configuredSummaryUnits(env:NodeJS.ProcessEnv=process.env):number|undefined{
 const policy=env.WEATHER_DB_SUMMARY_UNITS_REQUIRED??'NO';
 if(policy!=='YES'&&policy!=='NO')throw new Error('Invalid daily summary units policy');
 const raw=env.WEATHER_DB_SUMMARY_US_UNITS;
 if(raw===undefined){
  if(policy==='YES')throw new Error('Attested daily summary units are required');
  return undefined;
 }
 if(raw!=='1'&&raw!=='16'&&raw!=='17')throw new Error('Invalid daily summary units');
 return Number(raw);
}
const required=(key:string):string=>{
 const val=process.env[key];
 if(!val)throw new Error('Missing staging database configuration '+key);
 return val;
};
/** Millisecond budget per SQL statement; MariaDB enforces it server-side. */
export function databaseQueryTimeout(env:NodeJS.ProcessEnv=process.env):number{
 const raw=env.WEATHER_DB_QUERY_TIMEOUT_MS??'10000';
 if(!/^[0-9]+$/.test(raw))throw new Error('Invalid database query timeout');
 const value=Number(raw);
 if(!Number.isSafeInteger(value)||value<100||value>60000)throw new Error('Invalid database query timeout');
 return value;
}
export function createMariaDbReader(diagnostics=createSafeDiagnostics()):ArchiveReader{
 if(process.env.WEATHER_STAGING_ENABLED!=='YES')throw new Error('Staging is not enabled');
 const schema=required('WEATHER_DB_SCHEMA');
 if(!/^[A-Za-z0-9_.-]{1,64}$/.test(schema))throw new Error('Unsafe database schema');
 const port=Number(process.env.WEATHER_DB_PORT||3306);
 if(!Number.isSafeInteger(port)||port<1||port>65535)throw new Error('Invalid database port');
 const ssl=resolveDatabaseTlsOptions();
 const attestedSummaryUnits=configuredSummaryUnits();
 const strictGrants=strictReadOnlyPolicy();
 const pool=mariadb.createPool({
  host:required('WEATHER_DB_HOST'),port,database:schema,
  user:required('WEATHER_DB_USER'),password:required('WEATHER_DB_PASSWORD'),
  connectionLimit:2,connectTimeout:3000,acquireTimeout:5000,queryTimeout:databaseQueryTimeout()
  ,...(ssl?{ssl}:{})
 });
 // One bulk statement at a time leaves the second pool slot available for
 // current/readiness and the central archive observer. No unbounded bulk queue.
 const bulk=new BoundedQueryLane(12,3000);
 const bulkQuery=async(sql:string,params:unknown[])=>{
  const admitted=performance.now();let started:number|undefined,outcome:'ok'|'failed'|'rejected'='rejected';
  try{
   const result=await bulk.run(()=>{started=performance.now();return pool.query(sql,params);});
   outcome='ok';return result;
  }catch(error){if(started!==undefined)outcome='failed';throw error;}
  finally{
   const ended=performance.now();
   try{diagnostics.observeBulk({outcome,waitMs:(started??ended)-admitted,elapsedMs:ended-admitted,
    bulkRunning:bulk.running,bulkQueued:bulk.queued,poolActive:pool.activeConnections(),poolQueued:pool.taskQueueSize()});}
   catch{/* Metrics must never mask the SQL outcome. */}
  }
 };
 const table='`'+schema+'`.`archive`';
 const summaryTable=(metric:Metric):string=>{
  // Wind vector aggregates live in archive_day_wind; scalar direction counts have their own tables.
  const name=metric==='windSpeed'?'wind':metric;
  return '`'+schema+'`.`archive_day_'+name+'`';
 };
 let summaryUnitsPromise:Promise<number>|undefined;
 const summaryUnits=():Promise<number>=>{
  if(attestedSummaryUnits!==undefined)return Promise.resolve(attestedSummaryUnits);
  summaryUnitsPromise??=(async()=>{
   const rows=await pool.query(`SELECT usUnits FROM ${table} ORDER BY dateTime ASC LIMIT 1`) as {usUnits:number}[];
   const value=Number(rows[0]?.usUnits);
   if(value!==1&&value!==16&&value!==17)throw new Error('Cannot establish WeeWX daily summary units');
   return value;
  })().catch(error=>{summaryUnitsPromise=undefined;throw error;});
  return summaryUnitsPromise;
 };
 let grantCheck:Promise<void>|undefined;
 let grantCheckExpires=0;
 function ensureReadOnly():Promise<void>{
  if(grantCheck!==undefined&&(!strictGrants||performance.now()<grantCheckExpires))return grantCheck;
  grantCheckExpires=Infinity;
  grantCheck=(async()=>{
   // Check effective rights only on the configured archive schema. A shared
   // read-only web identity may have unrelated grants on other schemas; those
   // must neither disable this API nor weaken the production archive check.
   const users=await pool.query(`SELECT CONCAT(QUOTE(SUBSTRING_INDEX(CURRENT_USER(),'@',1)),
       '@',QUOTE(SUBSTRING_INDEX(CURRENT_USER(),'@',-1))) AS grantee, CURRENT_ROLE() AS activeRole`) as {grantee:string;activeRole:string|null}[];
   const grantee=users[0]?.grantee;
   if(!grantee)throw new Error('Cannot establish database account for read-only check');
   if(strictGrants){
    const global=await pool.query('SELECT PRIVILEGE_TYPE,IS_GRANTABLE FROM information_schema.USER_PRIVILEGES WHERE GRANTEE=?',[grantee]);
    const schemas=await pool.query('SELECT TABLE_SCHEMA,PRIVILEGE_TYPE,IS_GRANTABLE FROM information_schema.SCHEMA_PRIVILEGES WHERE GRANTEE=?',[grantee]);
    const tables=await pool.query('SELECT TABLE_SCHEMA,TABLE_NAME,PRIVILEGE_TYPE,IS_GRANTABLE FROM information_schema.TABLE_PRIVILEGES WHERE GRANTEE=?',[grantee]);
    const columns=await pool.query('SELECT TABLE_SCHEMA,TABLE_NAME,PRIVILEGE_TYPE,IS_GRANTABLE FROM information_schema.COLUMN_PRIVILEGES WHERE GRANTEE=?',[grantee]);
    const roles=await pool.query('SELECT COUNT(*) AS roleCount FROM information_schema.APPLICABLE_ROLES');
    assertStrictReadOnly(schema,global,schemas,tables,columns,users[0]?.activeRole,Number(roles[0]?.roleCount));
    return;
   }
   const globalRows=await pool.query(`SELECT PRIVILEGE_TYPE FROM information_schema.USER_PRIVILEGES
       WHERE GRANTEE=?`,[grantee]) as {PRIVILEGE_TYPE:string}[];
   const schemaRows=await pool.query(`SELECT PRIVILEGE_TYPE FROM information_schema.SCHEMA_PRIVILEGES
       WHERE GRANTEE=? AND TABLE_SCHEMA=?`,[grantee,schema]) as {PRIVILEGE_TYPE:string}[];
   const tableRows=await pool.query(`SELECT PRIVILEGE_TYPE FROM information_schema.TABLE_PRIVILEGES
       WHERE GRANTEE=? AND TABLE_SCHEMA=?`,[grantee,schema]) as {PRIVILEGE_TYPE:string}[];
   const grants=[...globalRows,...schemaRows,...tableRows].map(row=>String(row.PRIVILEGE_TYPE).toUpperCase());
   const forbidden=new Set(['INSERT','UPDATE','DELETE','CREATE','DROP','ALTER','INDEX','REFERENCES',
     'CREATE TEMPORARY TABLES','LOCK TABLES','EXECUTE','CREATE VIEW','SHOW VIEW','CREATE ROUTINE',
     'ALTER ROUTINE','EVENT','TRIGGER','GRANT OPTION','FILE','SUPER','RELOAD','PROCESS']);
   if(!grants.includes('SELECT')||grants.some(privilege=>forbidden.has(privilege)))
    throw new Error('Archive database credentials must be SELECT-only on '+schema);
  })().then(()=>{grantCheckExpires=performance.now()+60000;}).catch(error=>{grantCheck=undefined;grantCheckExpires=0;throw error;});
  return grantCheck;
 }

 const cols=['dateTime','usUnits','interval',...metricNames].map(x=>'`'+x+'`').join(', ');
 return {
   async latest(asOfEpoch:number):Promise<ArchiveRow|null>{
     await ensureReadOnly();
     const rows=await pool.query(`SELECT ${cols} FROM ${table}
       WHERE dateTime <= ? ORDER BY dateTime DESC LIMIT 1`,[asOfEpoch]) as ArchiveRow[];
     return rows[0]??null;
   },
   async history(metric:Metric,fromExclusive:number,toInclusive:number,limit:number):Promise<ArchiveRow[]>{
     // Caller validates metric against generated allowlist. Never accept SQL identifiers from HTTP.
     const column='`'+metric+'`';
     await ensureReadOnly();
     return await bulkQuery(`SELECT dateTime, usUnits, \`interval\`, ${column}
       FROM ${table} WHERE dateTime > ? AND dateTime <= ?
       ORDER BY dateTime ASC LIMIT ?`,
       [fromExclusive,toInclusive,limit]) as ArchiveRow[];
   },
   async historyPage(selectedMetrics:Metric[],fromExclusive:number,toInclusive:number,afterExclusive:number,limit:number):Promise<ArchiveRow[]>{
     if(afterExclusive<fromExclusive||afterExclusive>toInclusive||selectedMetrics.length===0||
       selectedMetrics.some(metric=>!metricNames.includes(metric)))throw new Error('Invalid archive page request');
     await ensureReadOnly();
     const selected=[...new Set(selectedMetrics)];
     const selectedColumns=selected.map(metric=>'`'+metric+'`').join(', ');
     return await bulkQuery(`SELECT dateTime, usUnits, \`interval\`, ${selectedColumns} FROM ${table}
       WHERE dateTime > ? AND dateTime <= ? ORDER BY dateTime ASC LIMIT ?`,
       [afterExclusive,toInclusive,limit]) as ArchiveRow[];
   },
   async dailySummaries(metric:Metric,fromInclusive:number,toExclusive:number,limit:number):Promise<DailySummaryRow[]>{
     await ensureReadOnly();
     const usUnits=await summaryUnits();
     const columns=metric==='windDir'?'dateTime, xsum, ysum, count, dirsumtime':
       'dateTime, min, mintime, max, maxtime, sum, count, wsum, sumtime';
     const query=metric==='windDir'
       ?`SELECT w.dateTime, w.xsum, w.ysum, COALESCE(d.count, 0) AS count, w.dirsumtime
          FROM ${summaryTable('windSpeed')} w
          LEFT JOIN ${summaryTable('windDir')} d ON d.dateTime=w.dateTime
          WHERE w.dateTime >= ? AND w.dateTime < ? ORDER BY w.dateTime ASC LIMIT ?`
       :metric==='windGustDir'
       ?`SELECT g.dateTime, g.max, g.maxtime, COALESCE(d.count, 0) AS count,
           a.windGustDir AS max_dir FROM ${summaryTable('windGust')} g
          LEFT JOIN ${summaryTable('windGustDir')} d ON d.dateTime=g.dateTime
          LEFT JOIN ${table} a ON a.dateTime=g.maxtime AND a.windGust=g.max
          WHERE g.dateTime >= ? AND g.dateTime < ? ORDER BY g.dateTime ASC LIMIT ?`
       :`SELECT ${columns} FROM ${summaryTable(metric)}
          WHERE dateTime >= ? AND dateTime < ? ORDER BY dateTime ASC LIMIT ?`;
     return (await bulkQuery(query,[fromInclusive,toExclusive,limit]) as Record<string,number|null>[]).map(row=>({
         dateTime:Number(row.dateTime),usUnits,
         min:row.min===undefined?null:row.min,mintime:row.mintime===undefined?null:row.mintime,
         max:row.max===undefined?null:row.max,maxtime:row.maxtime===undefined?null:row.maxtime,
         sum:row.sum===undefined?null:row.sum,count:row.count===undefined?null:row.count,
         wsum:row.wsum===undefined?null:row.wsum,sumtime:row.sumtime===undefined?null:row.sumtime,
         xsum:row.xsum===undefined?null:row.xsum,ysum:row.ysum===undefined?null:row.ysum,
         dirsumtime:row.dirsumtime===undefined?null:row.dirsumtime,
         max_dir:row.max_dir===undefined?null:row.max_dir
       })) as DailySummaryRow[];
   },
   async archiveWindow(fromInclusive:number,toInclusive:number,limit:number):Promise<ArchiveRow[]>{
     await ensureReadOnly();
     return await pool.query(`SELECT ${cols} FROM ${table}
       WHERE dateTime >= ? AND dateTime <= ? ORDER BY dateTime ASC LIMIT ?`,
       [fromInclusive,toInclusive,limit]) as ArchiveRow[];
   },
   async archiveAfter(afterExclusive:number,toInclusive:number,limit:number):Promise<ArchiveRow[]>{
     await ensureReadOnly();
     return await pool.query(`SELECT ${cols} FROM ${table}
       WHERE dateTime > ? AND dateTime <= ? ORDER BY dateTime ASC LIMIT ?`,
       [afterExclusive,toInclusive,limit]) as ArchiveRow[];
   },
   async sensorPresence(fromExclusive:number,toInclusive:number){
     if(!Number.isSafeInteger(fromExclusive)||!Number.isSafeInteger(toInclusive)||
        toInclusive<=fromExclusive||toInclusive-fromExclusive>172800)
      throw new Error('Sensor presence request must be at most 48h');
     await ensureReadOnly();
     const names=sensorMetricNames;
     const columns=names.flatMap((metric,index)=>{
      const field='`'+metric+'`';
      return [`COUNT(${field}) AS c${index}`,
       `MAX(CASE WHEN ${field} IS NOT NULL THEN dateTime ELSE NULL END) AS t${index}`];
     }).join(', ');
     const rows=await bulkQuery(`SELECT ${columns} FROM ${table}
       WHERE dateTime > ? AND dateTime <= ?`,[fromExclusive,toInclusive]) as Record<string,unknown>[];
     const row=rows[0]??{};
     return names.map((metric,index)=>({
      metric,count:Number(row['c'+index]??0),
      lastObservedAt:row['t'+index]===null||row['t'+index]===undefined?null:Number(row['t'+index])
     }));
   },
   async signalHistory(fromExclusive:number,toInclusive:number){
     if(!Number.isSafeInteger(fromExclusive)||!Number.isSafeInteger(toInclusive)||
       toInclusive<=fromExclusive||toInclusive-fromExclusive>168*3600)
      throw new Error('Invalid signal history range');
     await ensureReadOnly();
     const available=await pool.query(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'archive'`,[schema]) as {name:string}[];
     const known=new Set(available.map(item=>String(item.name)));
     const selected=diagnosticHistoryColumns.filter(c=>known.has(c));
     if(!selected.length)return {columns:[],rows:[]};
     const columns=selected.map(c=>'`'+c+'`').join(', ');
     const rows=await bulkQuery(`SELECT dateTime, \`interval\`, ${columns} FROM ${table}
       WHERE dateTime > ? AND dateTime <= ? ORDER BY dateTime ASC LIMIT ?`,
       [fromExclusive,toInclusive,signalHistoryLimit+1]) as Record<string,number|null>[];
     if(rows.length>signalHistoryLimit)throw new Error('Signal history exceeds bounded row limit');
     return {columns:[...selected],rows:rows.map(row=>({
       dateTime:Number(row.dateTime),interval:Number(row.interval),
       values:selected.map(c=>row[c]??null)
     }))};
   },
   async sensorAnalysisHistory(fromExclusive:number,toInclusive:number){
     if(!Number.isSafeInteger(fromExclusive)||!Number.isSafeInteger(toInclusive)||
       toInclusive<=fromExclusive||toInclusive-fromExclusive>30*86400)
      throw Error('Invalid sensor analysis range');
     await ensureReadOnly();
     const available=await pool.query(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'archive'`,[schema]) as {name:string}[];
     const known=new Set(available.map(item=>String(item.name)));
     const selected=analysisColumns.filter(c=>known.has(c));
     if(!selected.length)return {columns:[],rows:[]};
     const columns=selected.map(c=>'`'+c+'`').join(', ');
     const rows=await bulkQuery(`SELECT dateTime, usUnits, \`interval\`, ${columns} FROM ${table}
       WHERE dateTime > ? AND dateTime <= ? ORDER BY dateTime ASC LIMIT ?`,
       [fromExclusive,toInclusive,analysisRowLimit+1]) as Record<string,number|null>[];
     if(rows.length>analysisRowLimit)throw Error('Sensor analysis row limit exceeded');
     return {columns:[...selected],rows:rows.map(row=>({
      dateTime:Number(row.dateTime),interval:Number(row.interval),
      values:selected.map(c=>{
       const v=row[c];
       if(typeof v!=='number'||!Number.isFinite(v))return null;
       if(c==='outTemp'||c==='outHumidity'||c==='windSpeed'){
        const units=Number(row.usUnits);
        if(![1,16,17].includes(units))return null;
        const converted=publiclySafeReading(c,v,units,'metricwx',Number(row.dateTime)).value;
        if(converted===null)return null;
        if(c==='outTemp'&&(converted< -100||converted>70))return null;
        if(c==='outHumidity'&&(converted<0||converted>100))return null;
        if(c==='windSpeed'&&converted<0)return null;
        return converted;
       }
       return v;
      })
     }))};
   },
   async telemetrySnapshot(asOfEpoch:number){
     await ensureReadOnly();
     // Only explicitly allowlisted columns actually present in production may be read.
     const candidate=['ws80_sig','wh31_ch1_sig','wh31_ch2_sig','wh51_ch1_sig',
       'ws80_batt','pm25_Batt1','soilMoistBatt1','lightning_Batt','batteryStatus1','batteryStatus2',
       'ws80_rssi','wh57_rssi','wh40_rssi','wh41_ch1_rssi','wh51_ch1_rssi','wh31_ch1_rssi','wh26_rssi'];
     const available=await pool.query(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'archive'`,[schema]) as {name:string}[];
     const known=new Set(available.map(item=>String(item.name)));
     const selected=candidate.filter(c=>known.has(c));
     if(!selected.length)return [];
     const columns=selected.map(c=>'`'+c+'`').join(', ');
     const rows=await pool.query(`SELECT dateTime, ${columns} FROM ${table}
       WHERE dateTime > ? AND dateTime <= ? ORDER BY dateTime DESC LIMIT 500`,
       [asOfEpoch-86400,asOfEpoch]) as Record<string,number|null>[];
     return selected.flatMap(column=>{
       const row=rows.find(r=>r[column]!==null&&r[column]!==undefined&&Number.isFinite(Number(r[column])));
       return row?[{column,dateTime:Number(row.dateTime),value:Number(row[column])}]:[];
     });
   },
   async solarYear(startExclusive:number,endInclusive:number){
     await ensureReadOnly();
     const rows=await bulkQuery(`SELECT COUNT(*) AS records,
       SUM(CASE WHEN radiation BETWEEN 0 AND 1600 AND \`interval\` BETWEEN 1 AND 120 THEN 1 ELSE 0 END) AS validRecords,
       SUM(CASE WHEN radiation BETWEEN 0 AND 1600 AND \`interval\` BETWEEN 1 AND 120 THEN \`interval\` ELSE 0 END) AS validMinutes,
       SUM(CASE WHEN radiation BETWEEN 0 AND 1600 AND \`interval\` BETWEEN 1 AND 120 THEN radiation * \`interval\` ELSE 0 END) / 60000 AS energyKwhM2
       FROM ${table} WHERE dateTime > ? AND dateTime <= ? AND usUnits IN (1,16,17)`,
       [startExclusive,endInclusive]) as Record<string,number|null>[];
     const first=rows[0]??{};
     return {records:Number(first.records||0),validRecords:Number(first.validRecords||0),
       validMinutes:Number(first.validMinutes||0),energyKwhM2:Number(first.validRecords||0)>0?
       Number(first.energyKwhM2):null};
   },
   async ping():Promise<void>{
     await ensureReadOnly();
     // Check the actual pooled session, not only the configured TLS options.
     // This makes readiness fail closed when verified TLS was explicitly requested.
     if(ssl){
       const status=await pool.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'") as {Variable_name:string;Value:string}[];
       if(!status[0]?.Value)throw new Error('Verified database TLS is required');
     }
     await pool.query(`SELECT dateTime FROM ${table} ORDER BY dateTime DESC LIMIT 1`);
   },
   async close():Promise<void>{bulk.close();await pool.end();}
 };
}
