import {readFileSync} from 'node:fs';
import {getCACertificates} from 'node:tls';

/** Verified TLS is opt-in until the staging server has a trusted certificate.
 * Never set rejectUnauthorized:false, even for self-signed certificates.
 */
export function resolveDatabaseTlsOptions(
 env:NodeJS.ProcessEnv=process.env
):{rejectUnauthorized:true;ca:string|string[]}|undefined{
 const required=env.WEATHER_DB_TLS_REQUIRED??'NO';
 if(required!=='YES'&&required!=='NO')throw new Error('WEATHER_DB_TLS_REQUIRED must be YES or NO');
 const mode=(env.WEATHER_DB_TLS_MODE??(required==='YES'?'verify':'off')).trim().toLowerCase();
 const caFile=env.WEATHER_DB_TLS_CA_FILE?.trim();
 if(mode==='off'){
  if(required==='YES')throw new Error('Verified database TLS is required by deployment policy');
  if(caFile)throw new Error('Database TLS CA requires WEATHER_DB_TLS_MODE=verify');
  return undefined;
 }
 if(mode!=='verify')throw new Error('WEATHER_DB_TLS_MODE must be off or verify');
 if(!caFile){
  // MariaDB >=11.4 supports a separate password/fingerprint zero-config
  // trust path when ssl.ca is omitted. This policy explicitly requires
  // certificate-chain verification, including the default Node trust store.
  const ca=getCACertificates('default');
  if(ca.length===0)throw Error('No trusted database TLS CA certificates');
  return {rejectUnauthorized:true,ca};
 }
 if(!caFile.startsWith('/')||caFile.includes('\0'))
  throw new Error('Database TLS CA path must be absolute');
 try{
  const ca=readFileSync(caFile,'utf8');
  if(!ca.includes('-----BEGIN CERTIFICATE-----'))
   throw new Error('No PEM certificate');
  return {rejectUnauthorized:true,ca};
 }catch{
  // Never leak a credential or deployment path via an API startup error.
  throw new Error('Cannot load trusted database TLS CA certificate');
 }
}
