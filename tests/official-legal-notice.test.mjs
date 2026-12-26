import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
test('legal notice is visible on landing and registration; independent acceptance is mandatory',async()=>{
 const app=await read('public/app.js');
 const notice=app.match(/const legalNotice='([^']+)'/)[1];
 assert.match(notice,/18\+ only/);assert.match(notice,/Users are responsible/);assert.match(notice,/not end-to-end encrypted/);
 assert.match(app.slice(app.indexOf('function landing()'),app.indexOf('function landing()')+2500),/\+legalNotice\+/);
 assert.match(app.slice(app.indexOf('function emailSignup()'),app.indexOf('function emailCode(')),/\+legalNotice\+.*id="email"/);
 assert.match(app,/id="termsAgree" required/);assert.match(app,/id="privacyAgree" required/);
 assert.match(app,/ju18_legal_status/);assert.match(app,/ju18_accept/);
});
test('terms preserve Indian statutory rights and disclose payments, legacy data and grievance process',async()=>{
 const [index,terms,privacy,grievance]=await Promise.all([read('public/index.html'),read('public/terms.html'),read('public/privacy.html'),read('public/grievance.html')]);
 assert.match(index,/Legal notice/);
 for(const pattern of [/laws of India/i,/statutory rights/i,/Section 79/,/no automatic renewal/i,/UPI reference/i,/no blanket no-refund/i])assert.match(terms,pattern);
 assert.match(privacy,/not end-to-end encrypted/);assert.match(privacy,/forward secrecy/);assert.match(grievance,/Grievance Appellate Committee/);
});
