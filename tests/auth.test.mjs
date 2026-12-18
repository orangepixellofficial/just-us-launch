import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeAuthHandler} from '../server/auth.mjs';
const env={JUSTUS_LOCAL_ENABLED:'true',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public_test',JUSTUS_SERVER_SECRET:'sb_secret_mock'};
const ok=(d,s=200)=>Response.json(d,{status:s});
const request=(body,origin='http://127.0.0.1:5173')=>new Request(origin+'/api/chat-auth',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
const activation={action:'activate',username:'partner_1',password:'random-passphrase-123',temp:'LocalPartnerTest1234!',display:'Partner',adult:true,terms:true,privacy:true};
test('username login uses private lookup, exposes only tokens',async()=>{
 const calls=[];const h=makeAuthHandler({env,fetcher:async(u,o)=>{calls.push([u,o]);return u.includes('login_target')?ok('owner@example.com'):ok({access_token:'a',refresh_token:'r',email:'owner@example.com'})}});
 const r=await h(request({action:'login',username:'Owner_1',password:'password1234'}));
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{access_token:'a',refresh_token:'r'});
 assert.equal(JSON.parse(calls[0][1].body).p_username,'owner_1');assert.equal(calls[0][1].headers.apikey,env.JUSTUS_SERVER_SECRET);
 assert.equal(calls[1][1].headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
});
test('partner independently consents; no call on missing consent',async()=>{
 const h=makeAuthHandler({env,fetcher:()=>{throw Error('unexpected network call')}});
 assert.equal((await h(request({...activation,adult:false}))).status,400)
});
test('valid temporary credential activates once with synthetic Auth identifier',async()=>{
 let active=false;let calls=[];
 const h=makeAuthHandler({env,uuid:()=> 'mock-id',fetcher:async(u,o)=>{calls.push(u);if(u.endsWith('ju10_check_partner'))return ok(!active);if(u.endsWith('/admin/users')){const b=JSON.parse(o.body);assert.equal(b.email,'mock-id@accounts.justus.invalid');assert.equal(b.password,activation.password);return ok({id:'mock-uid'})}if(u.endsWith('ju10_activate_partner')){active=true;return ok(null)}throw Error('unexpected route')}});
 const r=await h(request(activation));assert.equal(r.status,200);assert.deepEqual(await r.json(),{activated:true});
 assert.equal((await h(request(activation))).status,401);assert.equal(calls.filter(x=>x.endsWith('/admin/users')).length,1)
});
test('wrong username or password never reveals the lookup',async()=>{
 const h=makeAuthHandler({env,fetcher:async(u)=>u.includes('login_target')?ok(null):ok({error:'invalid'},400)});
 const r=await h(request({action:'login',username:'unknown',password:'password1234'}));assert.equal(r.status,401);assert.deepEqual(await r.json(),{error:'Invalid username or password.'});
});
test('local configuration and origin gates; rate limit enforced',async()=>{
 const body={action:'login',username:'abc',password:'password1234'};
 const h=makeAuthHandler({env,fetcher:async(u)=>u.includes('login_target')?ok(null):ok({},400)});
 assert.equal((await h(request(body,'https://example.org'))).status,403);
 assert.equal((await makeAuthHandler({env:{}})(request(body))).status,503);
 for(let i=0;i<8;i++)assert.equal((await h(request(body))).status,401);
 assert.equal((await h(request(body))).status,429);
});

test('custom temporary password validation explains errors without calling upstream',async()=>{
 let calls=0;
 const h=makeAuthHandler({env,fetcher:()=>{calls++;throw Error('unexpected call')}});
 for(const temp of ['12345','        ','a'.repeat(73),'é'.repeat(37)]){
   const r=await h(request({...activation,temp}));assert.equal(r.status,400);assert.match((await r.json()).error,/Temporary password/);
 }
 assert.equal(calls,0);
});
test('partner must choose a different permanent password',async()=>{
 const h=makeAuthHandler({env,fetcher:()=>{throw Error('unexpected call')}});
 const r=await h(request({...activation,password:activation.temp}));assert.equal(r.status,400);assert.match((await r.json()).error,/must differ/);
});
test('new password is never trimmed or changed',async()=>{
 let sent;
 const h=makeAuthHandler({env,fetcher:async(u,o)=>{if(u.endsWith('ju10_check_partner')){assert.equal(JSON.parse(o.body).p_temp,'CustomCase123456!');return ok(true)} if(u.endsWith('/admin/users')){sent=JSON.parse(o.body).password;return ok({id:'test'})}return ok(null)}});
 const r=await h(request({...activation,temp:'CustomCase123456!',password:'A unique password 123'}));assert.equal(r.status,200);assert.equal(sent,'A unique password 123');
});

test('passwords may be letters-only, digits-only, Unicode, or contain spaces',async()=>{
 const accepted=['lettersonly','583726','0583726','space inside','éééééééé','a'.repeat(72)];
 for(const temp of accepted){
  const h=makeAuthHandler({env,fetcher:async(u,o)=>{if(u.endsWith('ju10_check_partner')){assert.equal(JSON.parse(o.body).p_temp,temp);return ok(true)}if(u.endsWith('/admin/users'))return ok({id:'mock-uid'});return ok(null)}});
  const r=await h(request({...activation,temp,password:'73918264'}));assert.equal(r.status,200,temp);
 }
});
test('existing shorter logins are passed through to Auth, not blocked by UI policy',async()=>{
 const h=makeAuthHandler({env,fetcher:async(u,o)=>{if(u.includes('login_target'))return ok('owner@example.test');assert.equal(JSON.parse(o.body).password,'short6');return ok({access_token:'a',refresh_token:'r'})}});
 const r=await h(request({action:'login',username:'owner_1',password:'short6'}));assert.equal(r.status,200);
});

test('temporary PIN and permanent login password are kept distinct and unmodified',async()=>{
 const calls=[];
 const h=makeAuthHandler({env,fetcher:async(u,o)=>{
  calls.push([u,JSON.parse(o.body)]);
  if(u.endsWith('ju10_check_partner'))return ok(true);
  if(u.endsWith('/admin/users'))return ok({id:'mock-user'});
  return ok(null);
 }});
 const r=await h(request({...activation,temp:'0583726',password:'073918'}));
 assert.equal(r.status,200);assert.equal(calls[0][1].p_temp,'0583726');
 assert.equal(calls[1][1].password,'073918');
 assert.equal(calls[2][1].p_temp,'0583726');
});
test('a permanent password shorter than six characters is rejected before upstream calls',async()=>{
 const h=makeAuthHandler({env,fetcher:()=>{throw Error('unexpected call')}});
 const r=await h(request({...activation,temp:'583726',password:'12345'}));
 assert.equal(r.status,400);assert.match((await r.json()).error,/Permanent password/);
});
test('reject malformed unicode and whitespace-only inputs consistently',async()=>{
 const {temporaryPasswordOk,newPasswordOk}=await import('../public/password-policy.js');
 assert.equal(temporaryPasswordOk('\u00a0'.repeat(6)),false);
 assert.equal(temporaryPasswordOk('😀😀😀😀😀😀'),true);
 assert.equal(temporaryPasswordOk('\ud800'.repeat(6)),false);
 assert.equal(newPasswordOk('07918364'),true);
 assert.equal(newPasswordOk('739182'),true);
 assert.equal(newPasswordOk('abcdef'),true);
 assert.equal(newPasswordOk('abcd'),false);
 assert.equal(newPasswordOk('alphabet'),true);
 assert.equal(newPasswordOk('  space  '),true);
});
test('Supabase policy failure is clearly distinguished from an invalid temporary password',async()=>{
 const h=makeAuthHandler({env,fetcher:async(u)=>u.endsWith('ju10_check_partner')?ok(true):ok({code:'weak_password'},400)});
 const r=await h(request({...activation,temp:'583726',password:'73918264'}));
 assert.equal(r.status,400);assert.match((await r.json()).error,/Supabase Auth security settings/);
});
