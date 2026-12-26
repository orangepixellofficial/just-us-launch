import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
// This replaces the retired public-beta checks with checks for the current
// public-release legal notice and actual standard-chat privacy model.
test('current legal notice is visible on landing and before buyer email entry',async()=>{
 const app=await read('public/app.js');
 const notice=app.match(/const legalNotice='([^']+)'/)[1];
 assert.match(notice,/18\+ only/);
 assert.match(notice,/consenting adults/i);
 assert.match(notice,/not end-to-end encrypted/);
 assert.match(notice,/Authorized service operators may access them/);
 const landing=app.slice(app.indexOf('function landing()'),app.indexOf('function landing()')+2500);
 assert.match(landing,/\+legalNotice\+/);
 const signup=app.slice(app.indexOf('function emailSignup()'),app.indexOf('function emailCode('));
 assert.match(signup,/\+legalNotice\+.*id="email"/);
 assert.match(app,/id="termsAgree" required/);
 assert.match(app,/id="privacyAgree" required/);
 assert.match(app,/ju21_accept/);
});
test('updated terms and privacy accurately explain current limits and preserve user rights',async()=>{
 const [index,privacy,terms,css]=await Promise.all([read('public/index.html'),read('public/privacy.html'),read('public/terms.html'),read('public/aurora.css')]);
 assert.match(index,/Legal notice/);
 assert.match(index,/not end-to-end encrypted/);
 assert.match(index,/authorized database operators may access them/);
 assert.match(index,/Existing encrypted history stays encrypted/);
 assert.match(index,/Statutory rights and platform duties remain/);
 assert.match(privacy,/not end-to-end encrypted/);
 assert.match(privacy,/authorized database operators/i);
 assert.match(privacy,/Previously encrypted text and media remain encrypted/);
 assert.match(terms,/no automatic renewal/i);
 assert.match(terms,/statutory rights/i);
 assert.match(css,/\.beta-disclaimer\{[^}]*background:var\(--surface-2\)/);
});

test('private-chat reassurance describes account-level privacy without absolute safety guarantees',async()=>{
 const [app,privacy,security]=await Promise.all([read('public/app.js'),read('public/privacy.html'),read('public/security.html')]);
 assert.match(app,/Your chat is restricted to the two authorized accounts in the app/);
 assert.match(app,/Use your own username and password/);
 assert.match(app,/Authorized service operators may access them/);
 assert.match(privacy,/Other ordinary users cannot browse your space/);
 assert.match(security,/Authorized database operators may access new stored content/);
 assert.match(security,/No system guarantees absolute security/);
 assert.doesNotMatch(app,/100% safe|100% secure/i);
});
