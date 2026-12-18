import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {feedbackError} from '../public/app.js';
const sql=readFileSync(new URL('../database/15-activity-feedback.sql',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),local=readFileSync(new URL('../server/local.mjs',import.meta.url),'utf8'),session=readFileSync(new URL('../server/session.mjs',import.meta.url),'utf8');
test('customer feedback requires valid submitted text, category and review rating',()=>{
 assert.equal(feedbackError('review',5,'Love it'),'');assert.equal(feedbackError('bug',null,'Audio failed'),'');
 for(const r of [null,0,6,1.5])assert.ok(feedbackError('review',r,'Hello'));
 assert.ok(feedbackError('unknown',null,'Hello'));assert.ok(feedbackError('bug',null,'Hi'));
});
test('feedback and aggregate activity are admin restricted and user submission is scoped',()=>{
 assert.equal([...sql.matchAll(/auth\.uid\(\) is null or public\.ju9_manual_is_admin\(\) is distinct from true/g)].length,3);
 assert.match(sql,/alter table public\.ju13_feedback enable row level security/);
 assert.match(sql,/revoke all on table public\.ju13_feedback from public,anon,authenticated/);
 assert.match(sql,/values\(uid,p_category,p_rating,btrim\(p_message\)\)/);
 assert.match(sql,/count\(distinct p.user_id\)/);
 assert.match(sql,/last_seen>now\(\)-interval '45 seconds'/);
 assert.match(sql,/for update/);assert.match(sql,/interval '1 minute'/);
 assert.doesNotMatch(sql,/select .*\.body|select .*\.payload/i);
});
test('dedicated admin URL is served and ordinary login no longer links to operator login',()=>{
 assert.match(local,/\['\/admin','index.html'\]/);
 assert.match(app,/const adminRoute=\(\)=>globalThis.location\?\.pathname==='\/admin'/);
 assert.match(app,/if\(adminRoute\(\)\)\{\s*if\(state.admin===true\)\{if\(state.mfa_required\)return adminMfa\(\)/);
 assert.doesNotMatch(app,/Owner email \/ admin|id="account"/);
 assert.match(app,/state\?\.admin!==true\|\|!adminRoute\(\)/);
});
test('activity and feedback list are read-retry operations but feedback submission is never replayed',()=>{
 const reads=session.match(/const READ_RETRY=[^\n]+/)[0];assert.match(reads,/ju13_admin_metrics/);assert.match(reads,/ju13_admin_feedback/);
 assert.doesNotMatch(reads,/ju13_submit_feedback|ju13_admin_review_feedback/);
});
