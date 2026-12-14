import test from 'node:test';
import assert from 'node:assert/strict';
import {assertStrictReadOnly,strictReadOnlyPolicy} from '../src/db-grant-policy.js';
const usage={PRIVILEGE_TYPE:'USAGE',IS_GRANTABLE:'NO'};
const select={PRIVILEGE_TYPE:'SELECT',IS_GRANTABLE:'NO',TABLE_SCHEMA:'fixture'};
test('strict policy is explicit and validates configuration',()=>{
 assert.equal(strictReadOnlyPolicy({}),false);
 assert.equal(strictReadOnlyPolicy({WEATHER_DB_STRICT_READONLY:'YES'}),true);
 assert.throws(()=>strictReadOnlyPolicy({WEATHER_DB_STRICT_READONLY:'maybe'}));
});
test('dedicated SELECT only identity passes; broad, delegated, unknown and role grants fail',()=>{
 assert.doesNotThrow(()=>assertStrictReadOnly('fixture',[usage],[select],[],[],null,0));
 for(const grant of [{...select,TABLE_SCHEMA:'other'},{...select,IS_GRANTABLE:'YES'},{...select,PRIVILEGE_TYPE:'UPDATE'},{...select,PRIVILEGE_TYPE:'NEW_UNKNOWN'}])
  assert.throws(()=>assertStrictReadOnly('fixture',[usage],[select,grant],[],[],null,0));
 assert.throws(()=>assertStrictReadOnly('fixture',[usage,{...select}],[select],[],[],null,0));
 assert.throws(()=>assertStrictReadOnly('fixture',[usage],[select],[],[{...select,PRIVILEGE_TYPE:'UPDATE'}],null,0));
 assert.throws(()=>assertStrictReadOnly('fixture',[usage],[select],[],[],null,1));
 assert.throws(()=>assertStrictReadOnly('fixture',[usage],[select],[],[],'role',0));
 assert.throws(()=>assertStrictReadOnly('fixture',[usage],[],[],[],null,0));
});
