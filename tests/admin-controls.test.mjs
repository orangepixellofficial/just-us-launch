import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {adminChangeError} from '../public/app.js';
const sql=readFileSync(new URL('../database/14-admin-controls.sql',import.meta.url),'utf8');
const server=readFileSync(new URL('../server/session.mjs',import.meta.url),'utf8');
test('valid admin durations are constrained and require a reason',()=>{
 for(const action of ['basic','premium','extend_trial']){assert.equal(adminChangeError(action,1,'Approved'),'');assert.equal(adminChangeError(action,365,'Approved'),'');for(const days of [0,366,1.5,NaN,null])assert.ok(adminChangeError(action,days,'Approved'))}
 for(const action of ['revoke_grant','suspend','resume']){assert.equal(adminChangeError(action,null,'Approved'),'');assert.ok(adminChangeError(action,30,'Approved'))}
 assert.ok(adminChangeError('delete_user',null,'Approved'));assert.ok(adminChangeError('premium',30,' '));
});
test('new SQL is transaction scoped, explicitly admin checked and audited',()=>{
 assert.match(sql,/\bbegin;/i);assert.match(sql,/commit;\s*$/i);
 assert.equal([...sql.matchAll(/auth\.uid\(\) is null or public\.ju9_manual_is_admin\(\) is distinct from true/g)].length,2);
 assert.match(sql,/for update;/i);assert.match(sql,/insert into public\.ju10_grant_audit/);
 assert.match(sql,/revoke all on function .* from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function .* to authenticated/);
 assert.doesNotMatch(sql,/delete from|drop table|disable row level security/i);
});
test('server only adds explicit new RPCs; audit can retry but mutation cannot',()=>{
 assert.match(server,/const RPCS=.*ju12_admin_change ju12_admin_audit/);
 const reads=server.match(/const READ_RETRY=[^\n]+/)[0];assert.match(reads,/ju12_admin_audit/);assert.doesNotMatch(reads,/ju12_admin_change/);
});
