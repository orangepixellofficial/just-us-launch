import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAccess,adminSummary,adminFilter} from '../public/app.js';
const now=Date.parse('2026-12-18T00:00:00Z');
const rows=[
 {username:'Amal',partner:'Izza',trial_until:'2026-12-21',paid_plan:'basic',paid_until:'2027-01-01'},
 {username:'Beta',trial_until:'2026-12-10',paid_plan:'premium',paid_until:'2027-01-01'},
 {username:'Gamma',trial_until:'2026-12-10',paid_plan:'basic',paid_until:'2027-01-01'},
 {username:'Delta',trial_until:'2026-12-20',suspended:true},
 {username:'Old',trial_until:'2026-12-10',paid_until:null}
];
test('admin status matches trial precedence, grant expiry, and suspension',()=>{
 assert.deepEqual(rows.map(r=>adminAccess(r,now)),['trial','premium','basic','suspended','expired']);
 assert.equal(adminAccess({trial_until:'2026-12-18'},now),'expired');
});
test('summary counts only returned records and unreviewed reports',()=>{
 assert.deepEqual(adminSummary(rows,[{reviewed_at:null},{reviewed_at:'2026-12-17'}],now),
 {owners:5,trial:1,basic:1,premium:1,suspended:1,expired:1,removed:0,setup:0,paired:1,pending:1});
});
test('search finds owner or partner with case-insensitive status filtering',()=>{
 assert.deepEqual(adminFilter(rows,'  iZZA ','trial',now),[rows[0]]);
 assert.deepEqual(adminFilter(rows,'izza','basic',now),[]);
 assert.deepEqual(adminFilter(rows,'','premium',now),[rows[1]]);
});
