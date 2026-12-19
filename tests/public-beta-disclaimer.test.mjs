import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
test('public beta disclaimer is visible on landing and before buyer email entry',async()=>{
 const app=await read('public/app.js');
 const notice=app.match(/const betaNotice='([^']+)'/)[1];
 assert.match(notice,/Adults 18\+ only/);
 assert.match(notice,/consenting adults/);
 assert.match(notice,/not end-to-end encrypted/);
 assert.match(notice,/fictional test content/);
 const landing=app.slice(app.indexOf('function landing()'),app.indexOf('function landing()')+2500);
 assert.match(landing,/\+betaNotice\+/);
 const signup=app.slice(app.indexOf('function emailSignup()'),app.indexOf('function emailCode('));
 assert.match(signup,/\+betaNotice\+.*id="email"/);
 assert.match(app,/data-dialog="terms" class="link" type="button">Read beta terms/);
 assert.match(app,/id="termsAgree" required/);
 assert.match(app,/id="privacyAgree" required/);
});
test('beta terms and privacy accurately explain current limits and preserve user rights',async()=>{
 const [index,privacy,css]=await Promise.all([read('public/index.html'),read('public/privacy.html'),read('public/aurora.css')]);
 assert.match(index,/Public beta disclaimer &amp; terms/);
 for(const pattern of [/18 or older/,/not end-to-end encrypted/,/permission/,/no automatic billing/,/online checkout is not available/,/applicable law/,/Send feedback/,/Safety controls/])assert.match(index,pattern);
 assert.match(privacy,/Public beta disclaimer/);
 assert.match(privacy,/not end-to-end encrypted/);
 assert.match(privacy,/dedicated public support email/);
 assert.match(css,/\.beta-disclaimer\{[^}]*background:var\(--surface-2\)/);
});
