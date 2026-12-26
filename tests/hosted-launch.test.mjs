import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {loadDeployment} from '../server/deployment.mjs';
import {createJustUsServer} from '../server/local.mjs';
import {makeAuthHandler} from '../server/auth.mjs';
const origin='https://justus-beta.example.com';
const env={JUSTUS_LOCAL_ENABLED:'true',JUSTUS_PUBLIC_ORIGIN:origin,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_SERVER_SECRET:'sb_secret_mock',JUSTUS_PASSWORD_PEPPER:'c'.repeat(64),PORT:'10000'};
const jwt=(role)=>'e30.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.sig';
const token='e30.'+Buffer.from(JSON.stringify({sub:'test-user',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.sig';
test('hosted deployment accepts only explicit HTTPS origin and valid public and private credential types',()=>{
 const s=loadDeployment(env,{hosted:true});
 assert.equal(s.origin,origin);assert.equal(s.host,'0.0.0.0');assert.equal(s.port,10000);
 assert.equal(s.publicConfig.allowSignup,false);assert.equal(s.minPasswordLength,4);
 assert.ok(!JSON.stringify(s.publicConfig).includes(env.JUSTUS_SERVER_SECRET));
 for(const change of [{JUSTUS_PUBLIC_ORIGIN:'http://example.com'},{JUSTUS_PUBLIC_ORIGIN:origin+'/path'},{SUPABASE_PUBLISHABLE_KEY:'sb_secret_mock'},{SUPABASE_PUBLISHABLE_KEY:jwt('service_role')},{JUSTUS_SERVER_SECRET:'sb_publishable_mock'},{SUPABASE_URL:'https://example.supabase.co.evil.test'},{PORT:'NaN'},{JUSTUS_LOCAL_ENABLED:'false'}])assert.throws(()=>loadDeployment({...env,...change},{hosted:true}));
 assert.equal(loadDeployment({...env,JUSTUS_PUBLIC_ORIGIN:'',RENDER_EXTERNAL_URL:origin},{hosted:true}).origin,origin);
 assert.equal(loadDeployment({...env,SUPABASE_PUBLISHABLE_KEY:jwt('anon'),JUSTUS_SERVER_SECRET:jwt('service_role')},{hosted:true}).publicConfig.key,jwt('anon'));
 assert.equal(loadDeployment(env).minPasswordLength,4);assert.equal(loadDeployment(env).host,'127.0.0.1');
});
test('public buyer signup requires an explicit operator option; default remains restricted',()=>{
 assert.equal(loadDeployment(env,{hosted:true}).publicConfig.allowSignup,false);
 assert.equal(loadDeployment({...env,JUSTUS_ALLOW_SIGNUP:'true'},{hosted:true}).publicConfig.allowSignup,true);
 assert.equal(loadDeployment({...env,JUSTUS_ALLOW_SIGNUP:'true'}).publicConfig.allowSignup,true);
 assert.equal(loadDeployment({...env,JUSTUS_ALLOW_SIGNUP:'TRUE'},{hosted:true}).publicConfig.allowSignup,false);
});
async function start(t,opts={}){
 const calls=[];
 const fetcher=async(url,options)=>{
  if(url.endsWith('ju23_release_ready'))return Response.json(true);
  calls.push({url,headers:options.headers});
  if(url.endsWith('ju15_admin_identity'))return Response.json(false);
  if(url.endsWith('ju10_login_target'))return Response.json('owner@example.com');
  if(url.includes('grant_type=password'))return Response.json({access_token:token,refresh_token:'mock-refresh'});
  if(url.endsWith('/auth/v1/user')&&options.method==='GET')return Response.json({id:'test-user',email:'owner@example.com'});
  if(url.endsWith('/auth/v1/user')&&options.method==='PUT')return Response.json({id:'test-user'});
  if(url.endsWith('ju11_sync'))return Response.json({access:true});
  throw Error('Unexpected mocked upstream: '+url);
 };
 const {server}=await createJustUsServer({env:{...env,...opts},hosted:true,fetcher});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;
 const request=(path,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port,path,method,headers:{Host:new URL(origin).host,...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers}},res=>{let chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}))});
  req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
 });
 return {request,calls};
}
test('hosted HTTP serves public routes, restrictive headers and safe runtime config without private assets',async t=>{
 const {request}=await start(t);
 assert.equal((await request('/healthz',{headers:{Host:'internal-host'}})).status,200);
 assert.equal((await request('/',{headers:{Host:'evil.example.com'}})).status,403);
 for(const path of ['/.env','/server/session.mjs','/database/07-free-trial.sql','/package.json'])assert.equal((await request(path)).status,404);
 const r=await request('/');
 assert.equal(r.status,200);assert.match(r.headers['strict-transport-security'],/max-age=/);
 assert.match(r.headers['content-security-policy'],/frame-ancestors 'self'/);
 assert.match(r.headers['content-security-policy'],/connect-src 'self' https:\/\/example\.supabase\.co/);
 assert.match(r.headers['content-security-policy'],/script-src 'self'/);assert.doesNotMatch(r.headers['content-security-policy'],/cdn\.jsdelivr/);assert.doesNotMatch(r.body,/cdn\.jsdelivr/);
 for(const m of r.body.matchAll(/<script>([\s\S]*?)<\/script>/g)){
  const hash=createHash('sha256').update(m[1]).digest('base64');assert.ok(r.headers['content-security-policy'].includes("'sha256-"+hash+"'"));
 }
 const config=await request('/config.js');
 assert.equal(config.status,200);assert.match(config.body,/"allowSignup":false/);assert.match(config.body,/"minPasswordLength":4/);assert.ok(!config.body.includes('sb_secret_mock'));
 assert.equal((await request('/privacy.html')).status,200);
 for(const path of ['/terms','/grievance','/payments.js','/room-crypto.js','/standard-chat.js','/device-crypto.js','/security','/refunds','/acceptable-use'])assert.equal((await request(path)).status,200);
 assert.equal((await request('/study.html')).status,200);
 assert.equal((await request('/admin')).status,200);
 assert.equal((await request('/buyer')).status,200);
});
test('hosted mutations require exact browser origin and use secure host-only opaque cookies',async t=>{
 const {request,calls}=await start(t);
 const body={action:'login',username:'owner',password:'short-existing'};
 for(const headers of [{},{Origin:'https://evil.example.com'},{Origin:origin,'Sec-Fetch-Site':'cross-site'}])assert.equal((await request('/api/chat-auth',{method:'POST',headers,body})).status,403);
 assert.equal(calls.length,0);
 const signed=await request('/api/chat-auth',{method:'POST',headers:{Origin:origin},body});
 assert.equal(signed.status,200);
 const set=signed.headers['set-cookie'][0];
 assert.match(set,/^__Host-ju_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=86400; Secure$/);
 assert.doesNotMatch(signed.body,/mock-refresh|access_token|sb_secret/);
 const cookie=set.split(';')[0];
 assert.equal((await request('/api/session',{headers:{Cookie:cookie}})).status,200);
 const rpc=await request('/api/rpc',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:{userId:'test-user',name:'ju11_sync',args:{}}});
 assert.equal(rpc.status,200);
 assert.equal(calls.find(x=>x.url.endsWith('ju11_sync')).headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
 const short=await request('/api/session/password',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:{userId:'test-user',password:'123456',currentPassword:'old-password'}});
 assert.equal(short.status,200);
 assert.equal((await request('/api/session/password',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:{userId:'test-user',password:'123',currentPassword:'old-password'}})).status,400);
 assert.equal((await request('/api/session/password',{method:'POST',headers:{Origin:origin,Cookie:cookie},body:{userId:'test-user',password:'unique password 1',currentPassword:'old-password'}})).status,200);
 const dup=await request('/api/session',{headers:{Cookie:cookie+'; '+cookie}});assert.deepEqual(JSON.parse(dup.body),{user:null});
});
test('old hosted activation endpoint is retired',async()=>{
 let calls=0;
 const h=makeAuthHandler({env,hosted:true,origins:new Set([origin]),minPasswordLength:12,fetcher:async()=>{calls++;return Response.json(null)}});
 const r=await h(new Request(origin+'/api/chat-auth',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'activate',username:'partner',temp:'abcdef',password:'123456',display:'Partner',adult:true,terms:true,privacy:true})}));
 assert.equal(r.status,400);assert.match((await r.json()).error,/buyer/);assert.equal(calls,0);
});
test('configured public support email appears in policy without exposing environment settings',async t=>{
 const {request}=await start(t,{JUSTUS_SUPPORT_EMAIL:'support@example.com'});
 const r=await request('/privacy.html');assert.match(r.body,/mailto:support@example\.com/);assert.ok(!r.body.includes('sb_secret_mock'));
});
