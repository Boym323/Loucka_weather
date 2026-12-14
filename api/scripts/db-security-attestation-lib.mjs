/** Pure, fail-closed evaluation of metadata SELECT/SHOW results.
 * Never expose grantees, host names, schema grant strings or connection secrets.
 */
const allowed=new Set(['SELECT','USAGE']);
const needed=['archive','archive_day_outTemp','archive_day_rain',
 'archive_day_wind','archive_day_windGust'];
const privilege=row=>String(row?.PRIVILEGE_TYPE??'').trim().toUpperCase();
const schema=row=>String(row?.TABLE_SCHEMA??'');
const isWrite=row=>!allowed.has(privilege(row))||String(row?.IS_GRANTABLE??'').toUpperCase()==='YES';

export function evaluateSecurityAttestation({
 expectedSchema,targetSchema,globalRows=[],schemaRows=[],tableRows=[],columnRows=[],applicableRoleCount=0,
 cipher='',tlsVerifyConfigured=false,activeRole=null,transportPolicy='verify-tls'
}){
 if(transportPolicy!=='verify-tls'&&transportPolicy!=='trusted-lan')
  throw new Error('Unsupported attestation transport policy');
 const tlsRequired=transportPolicy==='verify-tls';
 const validTarget=typeof targetSchema==='string'&&targetSchema===expectedSchema&&
  targetSchema==='pocasi-loucka.eu';
 const globalSelect=globalRows.some(r=>privilege(r)==='SELECT');
 const schemaSelect=schemaRows.some(r=>schema(r)===targetSchema&&privilege(r)==='SELECT');
 const tableAllows=needed.every(name=>globalSelect||schemaSelect||tableRows.some(r=>
  schema(r)===targetSchema&&String(r.TABLE_NAME??'')===name&&privilege(r)==='SELECT'));
 const targetWrite=globalRows.some(isWrite)||
  schemaRows.some(r=>schema(r)===targetSchema&&isWrite(r))||
  tableRows.some(r=>schema(r)===targetSchema&&isWrite(r))||
  columnRows.some(r=>schema(r)===targetSchema&&isWrite(r));
 const otherSchemaWrite=schemaRows.some(r=>schema(r)!==targetSchema&&isWrite(r))||
  tableRows.some(r=>schema(r)!==targetSchema&&isWrite(r))||
  columnRows.some(r=>schema(r)!==targetSchema&&isWrite(r));
 const overbroadRead=globalSelect||[...schemaRows,...tableRows,...columnRows].some(r=>schema(r)!==targetSchema&&privilege(r)==='SELECT');
 const hasRoles=!Number.isSafeInteger(applicableRoleCount)||applicableRoleCount!==0;
 const roleActive=activeRole!==null&&String(activeRole).trim()!==''&&
  String(activeRole).toUpperCase()!=='NULL';
 const encrypted=typeof cipher==='string'&&cipher.trim().length>0;
 const verifiedTls=encrypted&&tlsVerifyConfigured===true;
 const targetReadOnly=validTarget&&tableAllows&&!targetWrite;
 const ready=targetReadOnly&&(!tlsRequired||verifiedTls)&&!otherSchemaWrite&&!roleActive&&!hasRoles&&!overbroadRead;
 const blockers=[];
 if(!validTarget)blockers.push('target_schema_not_expected_archive');
 if(!tableAllows)blockers.push('missing_required_archive_select');
 if(targetWrite)blockers.push('write_grants_affect_target_archive');
 if(otherSchemaWrite)blockers.push('same_api_identity_has_other_schema_write_grants');
 if(roleActive)blockers.push('active_role_requires_manual_privilege_review');
 if(hasRoles)blockers.push('applicable_roles_require_manual_privilege_review');
 if(overbroadRead)blockers.push('select_scope_exceeds_target_archive_schema');
 const warnings=[];
 const transportFindings=[];
 if(!encrypted)transportFindings.push('database_session_not_encrypted');
 if(!tlsVerifyConfigured)transportFindings.push('database_certificate_verification_not_configured');
 if(tlsRequired)blockers.push(...transportFindings);
 else warnings.push(...transportFindings,
  'trusted_lan_assumption_not_network_verified');
 return {ready,transportPolicy,checks:{expectedOriginalSchema:validTarget,requiredSelect:tableAllows,
  targetReadOnly,transportEncrypted:encrypted,certificateVerified:verifiedTls,
  transportEncryptionRequired:tlsRequired,
  noOtherSchemaWriteGrants:!otherSchemaWrite,noActiveRole:!roleActive,
  noApplicableRoles:!hasRoles,noOverbroadSelect:!overbroadRead},
  blockers,warnings};
}
