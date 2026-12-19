import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAuthHandler} from '../server/auth.mjs';
import {authPassword} from '../server/credentials.mjs';
import {newPasswordOk} from '../public/password-policy.js';
const env={JUSTUS_LOCAL_ENABLED:'true',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public_test',JUSTUS_SERVER_SECRET:'sb_secret_mock',JUSTUS_PASSWORD_PEPPER:'a'.repeat(64)};
const ok=(d,s=200)=>Response.json(d,{status:s});
const request=(body,origin='http://127.0.0.1:5173')=>new Request(origin+'/api/chat-auth',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
test('username login uses private lookup and preserves existing passwords',async()=>{
 const calls=[];const h=makeAuthHandler({env,fetcher:async(u,o)=>{calls.push([u,o]);return u.includes('login_target')?ok('owner@example.com'):ok({access_token:'a',refresh_token:'r',email:'owner@example.com'})}});
 const r=await h(request({action:'login',username:'Owner_1',password:'short6'}));
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{access_token:'a',refresh_token:'r'});
 assert.equal(JSON.parse(calls[0][1].body).p_username,'owner_1');
 assert.equal(calls[0][1].headers.apikey,env.JUSTUS_SERVER_SECRET);
 assert.equal(JSON.parse(calls[1][1].body).password,'short6');
 assert.equal(calls[1][1].headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
});
test('temporary activation is retired; no Auth account or token generated',async()=>{
 let calls=0;const h=makeAuthHandler({env,fetcher:async()=>{calls++;throw Error('unexpected')}});
 const r=await h(request({action:'activate',username:'partner',password:'1234',temp:'old-code'}));
 assert.equal(r.status,400);assert.match((await r.json()).error,/buyer/);assert.equal(calls,0);
});
test('four-character password signs in using stable server-only transformation',async()=>{
 const email='id@accounts.justus.invalid',expected=authPassword(env,email,'0123'),seen=[];
 const h=makeAuthHandler({env,fetcher:async(u,o)=>{
  if(u.includes('login_target'))return ok(email);
  const {password}=JSON.parse(o.body);seen.push(password);
  return password===expected?ok({access_token:'a',refresh_token:'r'}):ok({},400)
 }});
 assert.equal((await h(request({action:'login',username:'partner',password:'0123'}))).status,200);
 assert.deepEqual(seen,['0123',expected]);
 assert.equal(Buffer.byteLength(expected),72);
 assert.equal(expected,authPassword(env,email.toUpperCase(),'0123'));
 assert.notEqual(expected,authPassword(env,'other@example.com','0123'));
 assert.notEqual(expected,authPassword(env,email,'1230'));
});
test('short credential policy, UTF-8 byte limit and no trimming',()=>{
 for(const p of ['0123','abcd','!@#$','😀😀😀😀',' a b ','a'.repeat(72)])assert.equal(newPasswordOk(p),true,p);
 for(const p of ['123','    ','  \u00a0 ','\ud800abc','a'.repeat(73),'é'.repeat(37)])assert.equal(newPasswordOk(p),false,p);
 assert.equal(authPassword(env,'owner@example.com','long password 123 '),'long password 123 ');
 assert.throws(()=>authPassword({},'owner@example.com','0123'),/not configured/);
});
test('wrong username never reveals lookup; origin and source rate gates are enforced',async()=>{
 const body={action:'login',username:'abc',password:'password1234'};
 const h=makeAuthHandler({env,fetcher:async(u)=>u.includes('login_target')?ok(null):ok({},400)});
 assert.equal((await h(request(body,'https://example.org'))).status,403);
 assert.equal((await makeAuthHandler({env:{}})(request(body))).status,503);
 for(let i=0;i<8;i++){const r=await h(request(body));assert.equal(r.status,401);assert.equal((await r.json()).error,'Invalid username or password.')}
 assert.equal((await h(request(body))).status,429);
});
test('Auth throttling is not retried',async()=>{
 let attempts=0;const h=makeAuthHandler({env,fetcher:async(u)=>u.includes('login_target')?ok('owner@example.com'):(attempts++,ok({},429))});
 const r=await h(request({action:'login',username:'owner',password:'1234'}));
 assert.equal(r.status,429);assert.equal(attempts,1);
});
