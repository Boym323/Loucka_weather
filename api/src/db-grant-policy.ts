/** Opt-in runtime gate; no GRANT or other mutations. Dedicated identity required. */
type Grant={PRIVILEGE_TYPE:string;IS_GRANTABLE?:string;TABLE_SCHEMA?:string;TABLE_NAME?:string};
export function strictReadOnlyPolicy(env:NodeJS.ProcessEnv=process.env):boolean{
 const value=env.WEATHER_DB_STRICT_READONLY??'NO';
 if(value!=='YES'&&value!=='NO')throw Error('Invalid database read-only policy');
 return value==='YES';
}
export function assertStrictReadOnly(schema:string,global:Grant[],schemas:Grant[],tables:Grant[],columns:Grant[],activeRole:string|null|undefined,roleCount:number):void{
 const forbidden=(row:Grant)=>row.IS_GRANTABLE!=='NO'||!['SELECT','USAGE'].includes(row.PRIVILEGE_TYPE);
 const scoped=[...schemas,...tables,...columns];
 const requiredSelect=schemas.some(r=>r.TABLE_SCHEMA===schema&&r.PRIVILEGE_TYPE==='SELECT')||
  tables.some(r=>r.TABLE_SCHEMA===schema&&r.TABLE_NAME==='archive'&&r.PRIVILEGE_TYPE==='SELECT');
 if((activeRole!==null&&activeRole!==undefined&&activeRole!==''&&activeRole!=='NONE')||roleCount!==0||
  global.some(r=>forbidden(r)||r.PRIVILEGE_TYPE==='SELECT')||
  scoped.some(r=>forbidden(r)||r.TABLE_SCHEMA!==schema)||!requiredSelect)
  throw Error('Dedicated database identity failed strict read-only policy');
}
