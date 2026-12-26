import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {once} from 'node:events';
import {makeSessionBridge} from '../server/session.mjs';
import {createJustUsServer} from '../server/local.mjs';
import {loadDeployment} from '../server/deployment.mjs';
const origin='https://justus.example.com',base='https://example.supabase.co',email='buyer@gmail.com';
const uid='11111111-1111-4111-8111-111111111111';
const env={JUSTUS_LOCAL_ENABLED:'true',JUSTUS_ALLOW_SIGNUP:'true',JUSTUS_GOOGLE_SIGNIN:'true',JUSTUS_PUBLIC_ORIGIN:origin,SUPABASE_URL:base,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_SERVER_SECRET:'sb_secret_mock',JUSTUS_PASSWORD_PEPPER:'x'.repeat(64)};
const makeToken=(ms)=>'e30.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(ms/1000)+3600})).toString('base64url')+'.sig';
const googleIdentity=(address=email)=>({provider:'google',identity_data:{email:address,email_verified:true}});
function fixture({google=true,signup=true,registered=true,confirmed=true,authEmail=email,identities=[googleIdentity()],exchangeStatus=200}={}){
 let time=Date.now();const calls=[];
 const fetcher=async(url,opts)=>{
  const body=opts.body?JSON.parse(opts.body):null;calls.push({url,body,headers:opts.headers});
  if(url.endsWith('/token?grant_type=pkce'))return Response.json(exchangeStatus===200?{access_token:makeToken(time),refresh_token:'secret-refresh'}:{code:'bad_code_verifier'},{status:exchangeStatus});
  if(url.endsWith('/auth/v1/user')&&opts.method==='GET')return Response.json({id:uid,email:authEmail,email_confirmed_at:confirmed?'2026-12-19T00:00:00Z':null,identities});
  if(url.endsWith('ju17_register_verified_buyer'))return Response.json(registered);
  if(url.endsWith('ju15_admin_identity'))return Response.json(false);
  if(url.endsWith('/auth/v1/user')&&opts.method==='PUT')return Response.json({id:uid});
  if(url.endsWith('/auth/v1/logout?scope=others'))return Response.json({});
  throw Error('Unexpected '+url);
 };
 const h=makeSessionBridge({env:{...env,JUSTUS_GOOGLE_SIGNIN:google?'true':'false',JUSTUS_ALLOW_SIGNUP:signup?'true':'false'},hosted:true,origins:new Set([origin]),clock:()=>time,fetcher,login:async()=>Response.json({}, {status:401})});
 const post=(body,cookie='',site='same-origin')=>h(new Request(origin+'/api/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':site,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)}),'source');
 const start=()=>post({action:'google-start',redirect_to:'https://evil.example',email:'spoof@example.com'});
 const callback=(cookie,code='mock-code',query='')=>h(new Request(origin+'/api/session/google-callback?code='+code+query,{headers:{'Sec-Fetch-Site':'cross-site',...(cookie?{Cookie:cookie}:{})}}),'source');
 const session=cookie=>h(new Request(origin+'/api/session',{headers:{Cookie:cookie}}),'source');
 const password=cookie=>h(new Request(origin+'/api/session/password',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({userId:uid,password:'0123'})}),'source');
 return{calls,start,callback,session,password,post,advance:ms=>time+=ms};
}
const cookie=r=>r.headers.get('set-cookie')?.split(';')[0];
test('Google start generates server-only PKCE flow bound to one Lax host cookie; no client redirect or email trusted',async()=>{
 const f=fixture(),r=await f.start();assert.equal(r.status,200);
 assert.match(r.headers.get('set-cookie'),/^__Host-ju_google_attempt=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
 const data=await r.json(),u=new URL(data.url);
 assert.equal(u.origin,base);assert.equal(u.pathname,'/auth/v1/authorize');
 assert.equal(u.searchParams.get('provider'),'google');
 assert.equal(u.searchParams.get('redirect_to'),origin+'/api/session/google-callback');
 assert.equal(u.searchParams.get('code_challenge_method'),'s256');
 assert.equal(u.searchParams.get('code_challenge').length,43);assert.equal(f.calls.length,0);
 assert.ok(!('verifier' in data));assert.ok(!u.searchParams.has('code_verifier'));
 const result=await f.callback(cookie(r),'code','&next=https%3A%2F%2Fevil.example');
 assert.equal(result.status,303);assert.equal(result.headers.get('location'),'/buyer?google=ok');
 assert.match(result.headers.get('set-cookie'),/^__Host-ju_session=.*HttpOnly; SameSite=Strict; Max-Age=86400; Secure$/);
 const tokenCall=f.calls[0];assert.equal(tokenCall.url,base+'/auth/v1/token?grant_type=pkce');
 assert.equal(createHash('sha256').update(tokenCall.body.code_verifier).digest('base64url'),u.searchParams.get('code_challenge'));
 assert.equal(tokenCall.body.auth_code,'code');assert.equal(tokenCall.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
 assert.deepEqual(f.calls[2].body,{p_uid:uid,p_email:email,p_allow_public:true});
 assert.equal(f.calls[2].headers.apikey,env.JUSTUS_SERVER_SECRET);
 assert.equal(await result.text(),'');assert.deepEqual(await (await f.session(cookie(result))).json(),{user:{id:uid,email}});
 assert.ok(!f.calls.some(c=>c.url.endsWith('/otp')));
});
test('callback rejects without attempt, expired attempt, wrong cookie and replay; no exchange from a forged browser request',async()=>{
 const f=fixture();
 assert.equal((await f.callback('')).headers.get('location'),'/buyer?google=retry');
 const r=await f.start(),c=cookie(r);
 assert.equal((await f.callback('__Host-ju_google_attempt='+'f'.repeat(64))).headers.get('location'),'/buyer?google=retry');
 f.advance(600001);assert.equal((await f.callback(c)).headers.get('location'),'/buyer?google=retry');
 assert.equal(f.calls.length,0);
 const c2=cookie(await f.start());assert.equal((await f.callback(c2)).headers.get('location'),'/buyer?google=ok');
 const n=f.calls.length;assert.equal((await f.callback(c2)).headers.get('location'),'/buyer?google=retry');assert.equal(f.calls.length,n);
});
test('an unverified or unrelated Google identity is not enrolled',async()=>{
 for(const opts of [
  {confirmed:false},{identities:[]},{identities:[{provider:'email',identity_data:{email,email_verified:true}}]},
  {identities:[{provider:'google',identity_data:{email,email_verified:false}}]},
  {identities:[googleIdentity('other@gmail.com')]},
  {authEmail:'buyer@other.example',identities:[googleIdentity('buyer@other.example')]}
 ]){
  const f=fixture(opts),r=await f.callback(cookie(await f.start()));
  assert.equal(r.headers.get('location'),'/buyer?google=email');assert.doesNotMatch(r.headers.get('set-cookie'),/__Host-ju_session/);
  assert.ok(!f.calls.some(c=>c.url.endsWith('ju17_register_verified_buyer')));
 }
});
test('Google Workspace verified identity with matching hosted domain can enroll',async()=>{
 const mail='buyer@company.example',f=fixture({authEmail:mail,identities:[{provider:'google',identity_data:{email:mail,email_verified:true,hd:'company.example'}}]});
 assert.equal((await f.callback(cookie(await f.start()))).headers.get('location'),'/buyer?google=ok');
});
test('Google sign-in honors public signup switch and service-only buyer approval for existing, removed, partner and operator identities',async()=>{
 const denied=fixture({signup:false,registered:false}),r=await denied.callback(cookie(await denied.start()));
 assert.equal(r.headers.get('location'),'/buyer?google=paused');assert.doesNotMatch(r.headers.get('set-cookie'),/__Host-ju_session/);
 assert.equal(denied.calls.at(-1).body.p_allow_public,false);
 const allowed=fixture({signup:false,registered:true});
 assert.equal((await allowed.callback(cookie(await allowed.start()))).headers.get('location'),'/buyer?google=ok');
 assert.equal(allowed.calls.at(-1).body.p_allow_public,false);
 const blocked=fixture({registered:false});assert.equal((await blocked.callback(cookie(await blocked.start()))).headers.get('location'),'/buyer?google=denied');
});
test('disabled Google, wrong request origin, rate limit and rejected PKCE fail without a session',async()=>{
 const off=fixture({google:false});assert.equal((await off.start()).status,503);
 const f=fixture();assert.equal((await f.post({action:'google-start'},'','cross-site')).status,403);
 for(const status of [400,429]){
  const x=fixture({exchangeStatus:status}),r=await x.callback(cookie(await x.start()));
  assert.equal(r.headers.get('location'),status===429?'/buyer?google=busy':'/buyer?google=retry');
  assert.doesNotMatch(r.headers.get('set-cookie'),/__Host-ju_session/);assert.equal(x.calls.length,1);
 }
});
test('a recent verified Google buyer can set a permanent password, with no OTP or old activation',async()=>{
 const f=fixture(),r=await f.callback(cookie(await f.start()));
 assert.equal((await f.password(cookie(r))).status,200);
 assert.notEqual(f.calls.find(c=>c.url.endsWith('/user')&&c.body?.password).body.password,'0123');
 assert.equal((await f.password(cookie(r))).status,403); // one-time bootstrap; next change needs current password
});
test('Google route is served by hosted HTTP with no-store and flag is opt-in',async t=>{
 assert.equal(loadDeployment({...env,JUSTUS_GOOGLE_SIGNIN:'false'},{hosted:true}).publicConfig.googleSignIn,false);
 assert.equal(loadDeployment(env,{hosted:true}).publicConfig.googleSignIn,true);
 const {server}=await createJustUsServer({env:{...env,JUSTUS_ALLOW_SIGNUP:"false"},hosted:true,fetcher:async url=>{
  if(url.endsWith('ju21_release_ready'))return Response.json(true);
  throw Error('Unexpected '+url);
 }});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const r=await new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:'/api/session/google-callback?code=untrusted',headers:{Host:new URL(origin).host,'Sec-Fetch-Site':'cross-site'}},res=>{res.resume();res.on('end',()=>resolve(res))});req.on('error',reject);req.end()});
 assert.equal(r.statusCode,303);assert.equal(r.headers.location,'/buyer?google=retry');assert.match(r.headers['cache-control'],/^no-store(?:, no-store)*$/);
});
test('buyer Google sign-in is primary, email recovery and permanent partner setup remain unchanged',async()=>{
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/if\(cfg.emailOtpEnabled===true\)return emailSignup\(\)/);assert.match(app,/Continue with Google/);
 assert.match(app,/Use email verification instead/);assert.match(app,/Create permanent partner account/);
 assert.match(app,/Continue without changing password/);
 assert.doesNotMatch(app,/First-time partner setup|activateForm/);
});

test('Google-only development uses exact loopback callback and cannot use a cross-origin attempt',async()=>{
 const local='http://localhost:5173',ip='http://127.0.0.1:5173';
 const localEnv={...env,JUSTUS_GOOGLE_LOCAL:'true',JUSTUS_EMAIL_OTP_ENABLED:'false'};
 assert.equal(loadDeployment(localEnv).publicConfig.googleSignIn,true);
 assert.equal(loadDeployment(localEnv).publicConfig.emailOtpEnabled,false);
 assert.equal(loadDeployment({...localEnv,JUSTUS_GOOGLE_LOCAL:'false'}).publicConfig.googleSignIn,false);
 const calls=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,body:opts.body?JSON.parse(opts.body):null});
  if(url.endsWith('/token?grant_type=pkce'))return Response.json({access_token:makeToken(Date.now()),refresh_token:'mock-refresh'});
  if(url.endsWith('/auth/v1/user'))return Response.json({id:uid,email,email_confirmed_at:'2026-12-19T00:00:00Z',identities:[googleIdentity()]});
  if(url.endsWith('ju17_register_verified_buyer'))return Response.json(true);
  throw Error('Unexpected '+url);
 };
 const h=makeSessionBridge({env:localEnv,hosted:false,origins:new Set([local,ip]),fetcher,login:async()=>Response.json({}, {status:401})});
 const post=(at,body,originHeader=at)=>h(new Request(at+'/api/session',{method:'POST',headers:{Origin:originHeader,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 assert.equal((await post(local,{action:'google-start'},ip)).status,403);
 const start=await post(local,{action:'google-start'});
 assert.equal(start.status,200);
 assert.match(start.headers.get('set-cookie'),/^ju_local_google_attempt=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/);
 const authorize=new URL((await start.json()).url);
 assert.equal(authorize.searchParams.get('redirect_to'),local+'/api/session/google-callback');
 const cb=(at)=>h(new Request(at+'/api/session/google-callback?code=mock-code',{headers:{Cookie:cookie(start),'Sec-Fetch-Site':'cross-site'}}));
 assert.equal((await cb(ip)).headers.get('location'),'/buyer?google=retry');assert.equal(calls.length,0);
 const done=await cb(local);assert.equal(done.headers.get('location'),'/buyer?google=ok');
 assert.match(done.headers.get('set-cookie'),/^ju12_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=86400$/);
 assert.equal((await cb(local)).headers.get('location'),'/buyer?google=retry');
 assert.deepEqual(await (await h(new Request(local+'/api/session',{headers:{Cookie:cookie(done)}}))).json(),{user:{id:uid,email}});
 assert.ok(!calls.some(c=>c.url.endsWith('/otp')));
});

test('Google local mode is opt-in and cannot run on a non-loopback origin',async()=>{
 for(const [origins,at,flag] of [[new Set(['http://localhost:5173']),'http://localhost:5173','false'],[new Set(['http://192.168.0.10:5173']),'http://192.168.0.10:5173','true']]){
  const h=makeSessionBridge({env:{...env,JUSTUS_GOOGLE_LOCAL:flag},hosted:false,origins,fetcher:async()=>{throw Error('Must not call provider')}});
  const r=await h(new Request(at+'/api/session',{method:'POST',headers:{Origin:at,'Content-Type':'application/json'},body:JSON.stringify({action:'google-start'})}));
  assert.equal(r.status,503);
 }
});

test('Google-only mode rejects both OTP start and verify at backend before any provider call',async()=>{
 let calls=0;
 const h=makeSessionBridge({env:{...env,JUSTUS_EMAIL_OTP_ENABLED:'false'},hosted:true,origins:new Set([origin]),fetcher:async()=>{calls++;throw Error('Must not call provider')}});
 for(const action of ['email-code','verify-code']){
  const r=await h(new Request(origin+'/api/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action,email,code:'123456'})}));
  assert.equal(r.status,403);assert.equal((await r.json()).code,'EMAIL_OTP_DISABLED');
 }
 assert.equal(calls,0);
});
