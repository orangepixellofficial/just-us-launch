import test from 'node:test';
import assert from 'node:assert/strict';
import {loginLimiter,clientSource,operationLimiter} from '../server/limits.mjs';
import {makeAuthHandler} from '../server/auth.mjs';
import {makeSessionBridge} from '../server/session.mjs';
import {createJustUsServer} from '../server/local.mjs';
import {readFile} from 'node:fs/promises';
const origin='https://test.example.com',origins=new Set([origin]), env={JUSTUS_LOCAL_ENABLED:'true',JUSTUS_PUBLIC_ORIGIN:origin,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_SERVER_SECRET:'sb_secret_mock',PORT:'10000'};
const token=(id,aal='aal1')=>'e30.'+Buffer.from(JSON.stringify({sub:id,aal,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.mock';
const req=(p,data,cookie)=>new Request(origin+p,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
const response=(data,status=200)=>Response.json(data,{status});
test('one source exhausting the login budget does not deny an unrelated source, and spoofed headers are ignored by default',async()=>{
 const h=makeAuthHandler({env,origins,hosted:true,fetcher:async url=>url.endsWith('ju10_login_target')?response(null):response({},401)});
 const auth=(source,i)=>h(req('/api/chat-auth',{action:'login',username:'test_'+i,password:'dummy'}),source);
 for(let i=0;i<100;i++)assert.equal((await auth('sourceA',i)).status,i<24?401:429);
 assert.equal((await auth('sourceB',99)).status,401);
 const fake={headers:{'x-forwarded-for':'192.0.2.9, 192.0.2.8'},socket:{remoteAddress:'192.0.2.1'}};
 assert.equal(clientSource(fake), '192.0.2.1'); assert.equal(clientSource(fake,true),'192.0.2.8');
});
test('fixed-window identity limit resets; per-account RPC concurrency is isolated',()=>{
 let n=0;const allow=loginLimiter(()=>n);
 for(let i=0;i<8;i++)assert.equal(allow('ip','login','alice'),true);
 assert.equal(allow('ip','login','alice'),false);n+=300001;assert.equal(allow('ip','login','alice'),true);
 const op=operationLimiter(()=>n), fin=[];for(let i=0;i<5;i++)fin.push(op('a','sync'));
 assert.equal(op('a','sync'),null);assert.ok(op('b','sync'));fin[0]();assert.ok(op('a','sync'));
});
function fixture(aal='aal1'){
 const calls=[];
 const fetcher=async(url,options)=>{
  calls.push(url);
  if(url.endsWith('/auth/v1/user')){const claims=JSON.parse(Buffer.from(options.headers.Authorization.split('.')[1],'base64url'));return response({id:claims.sub,email:'test@example.com',factors:[{id:'12345678-1234-1234-1234-123456789abc',factor_type:'totp',status:'verified'}]})}
  if(url.endsWith('ju15_admin_identity'))return response(true);
  if(url.endsWith('/challenge'))return response({id:'mock-challenge'});
  if(url.endsWith('/verify'))return response({access_token:token('alice','aal2'),refresh_token:'new-refresh'});
  if(url.endsWith('ju11_sync'))return response({access:true});
  if(url.endsWith('ju13_admin_metrics'))return response({online_users:2});
  if(url.endsWith('ju11_react'))return response({message:'private SQL detail',code:'42501'},403);
  throw Error('unmocked '+url)
 };
 const h=makeSessionBridge({env,origins,hosted:true,minPasswordLength:12,fetcher,login:async r=>{const {username}=await r.json();return response({access_token:token(username,aal),refresh_token:'mock'})}});
 async function sign(username){let r=await h(req('/api/chat-auth',{username}));assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]}
 const rpc=(uid,c,name)=>h(req('/api/rpc',{userId:uid,name,args:{}},c));
 return {h,sign,rpc,calls};
}
test('three-session cap prevents one user holding all slots',async()=>{
 const x=fixture(), sessions=[];
 for(let i=0;i<150;i++)sessions.push(await x.sign('alice'));
 assert.equal((await x.rpc('alice',sessions[0],'ju11_sync')).status,401);
 assert.equal((await x.rpc('alice',sessions.at(-1),'ju11_sync')).status,200);
 assert.equal((await x.rpc('bob',await x.sign('bob'),'ju11_sync')).status,200);
});
test('AAL1 blocks admin RPC and legacy endpoint; MFA verify rotates session and permits admin request',async()=>{
 const x=fixture(), c=await x.sign('alice');
 assert.equal((await x.rpc('alice',c,'ju13_admin_metrics')).status,403);
 assert.equal((await x.rpc('alice',c,'ju10_admin_change')).status,404);
 assert.ok(!x.calls.some(x=>x.endsWith('ju13_admin_metrics')));
 const r=await x.h(req('/api/session/mfa',{userId:'alice',action:'verify',factorId:'12345678-1234-1234-1234-123456789abc',code:'123456'},c));
 assert.equal(r.status,200);const newCookie=r.headers.get('set-cookie').split(';')[0];assert.notEqual(c,newCookie);
 assert.equal((await x.rpc('alice',c,'ju11_sync')).status,401);
 assert.equal((await x.rpc('alice',newCookie,'ju13_admin_metrics')).status,200);
});
test('password update without proof is rejected and raw SQL errors hidden',async()=>{
 const x=fixture(),c=await x.sign('alice');
 assert.equal((await x.h(req('/api/session/password',{userId:'alice',password:'long-password-123'},c))).status,403);
 const r=await x.rpc('alice',c,'ju11_react');assert.equal(r.status,403);assert.doesNotMatch(await r.text(),/private SQL detail/);
 const a=await x.h(req('/api/session',{action:'adopt',access_token:token('alice'),refresh_token:'mock'}));assert.equal(a.status,400);
});
test('Hosted startup fails closed without database security migration',async()=>{
 await assert.rejects(createJustUsServer({env:{...env,JUSTUS_PASSWORD_PEPPER:"p".repeat(32)},hosted:true,fetcher:async()=>response(false)}),/Install and verify/);
});
test('database migration statically includes critical boundaries; SQL execution requires staging',async()=>{
 const sql=await readFile(new URL('../database/17-security-hardening.sql',import.meta.url),'utf8');
 assert.match(sql,/auth\.jwt\(\)->>'aal',''\)='aal2'/);
 assert.match(sql,/not public\.ju15_owner_approved\(uid\)/);
 assert.match(sql,/revoke all on function public\.ju15_create_partner_invite\(text\),public\.ju10_reserve_partner\(text,text\),public\.ju10_admin_change\(uuid,text\)/);
 assert.match(sql,/public\.ju15_rate\('ju11_sync',100\)/);
 assert.match(sql,/revoke select on public\.ju9_messages/);assert.match(sql,/ju15_media_signature/);
 assert.match(sql,/ju15_maintain/);assert.match(sql,/ju15_purge_closed/);
});
test('email codes are sent and verified only for approved existing owners',async()=>{
 const calls=[];
 const fetcher=async(url,options)=>{
  calls.push({url,body:options.body?JSON.parse(options.body):null});
  if(url.endsWith('ju17_buyer_email_policy'))return response(JSON.parse(options.body).p_email==='approved@example.com'?'approved':'new');
  if(url.endsWith('ju17_register_verified_buyer'))return response(true);
  if(url.endsWith('/otp'))return response({});
  if(url.endsWith('/verify'))return response({access_token:token('alice'),refresh_token:'mock'});
  if(url.endsWith('/auth/v1/user'))return response({id:'alice',email:'approved@example.com',email_confirmed_at:'2026-12-19T00:00:00Z'});
  throw Error('unexpected URL');
 };
 const h=makeSessionBridge({env,origins,hosted:true,fetcher,login:async()=>response({},401)});
 const action=(data)=>h(req('/api/session',data),'source');
 assert.equal((await action({action:'email-code',email:'unapproved@example.com'})).status,200);
 assert.equal((await action({action:'verify-code',email:'unapproved@example.com',code:'123456'})).status,401);
 assert.equal(calls.filter(c=>c.url.endsWith('/otp')||c.url.endsWith('/verify')).length,0);
 assert.equal((await action({action:'email-code',email:'approved@example.com'})).status,200);
 assert.equal(calls.find(c=>c.url.endsWith('/otp')).body.create_user,false);
 assert.equal((await action({action:'verify-code',email:'approved@example.com',code:'123456'})).status,200);
});
