import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeSessionBridge} from '../server/session.mjs';
const origin='https://test.example.com',origins=new Set([origin]);
const env={JUSTUS_LOCAL_ENABLED:'true',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_SERVER_SECRET:'sb_secret_mock'};
const id='11111111-1111-4111-8111-111111111111';
const email='new@example.com';
const makeToken=()=> 'e30.'+Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.mock';
function fixture({signup=true,policy='new',sendStatus=200,verifyStatus=200,confirm=true,authEmail=email,registered=true,registerStatus=200}={}){
 const calls=[];
 const fetcher=async(url,opts)=>{
  const data=opts.body?JSON.parse(opts.body):null;calls.push({url,data,headers:opts.headers});
  if(url.endsWith('ju17_buyer_email_policy'))return Response.json(policy);
  if(url.endsWith('/otp'))return Response.json({}, {status:sendStatus});
  if(url.endsWith('/verify'))return Response.json(verifyStatus===200?{access_token:makeToken(),refresh_token:'mock-secret-refresh'}:{code:'otp_expired'}, {status:verifyStatus});
  if(url.endsWith('/auth/v1/user'))return Response.json({id,email:authEmail,email_confirmed_at:confirm?'2026-12-19T00:00:00Z':null});
  if(url.endsWith('ju17_register_verified_buyer'))return Response.json(registered,{status:registerStatus});
  throw Error('Unexpected '+url);
 };
 const h=makeSessionBridge({env:{...env,JUSTUS_ALLOW_SIGNUP:signup?'true':'false'},hosted:true,origins,fetcher,login:async()=>Response.json({}, {status:401})});
 const action=(data,source='test-source')=>h(new Request(origin+'/api/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)}),source);
 return {calls,send:(source)=>action({action:'email-code',email},source),verify:(code='123456',source)=>action({action:'verify-code',email,code,userId:'untrusted-id',plan:'premium'},source)};
}
test('new public email can receive OTP; no eligibility or grant until proof',async()=>{
 const x=fixture();
 assert.equal((await x.send()).status,200);
 assert.deepEqual(x.calls.map(c=>c.url.split('/').at(-1)),['ju17_buyer_email_policy','otp']);
 assert.deepEqual(x.calls[1].data,{email,create_user:true});
 const r=await x.verify();assert.equal(r.status,200);assert.ok(r.headers.get('set-cookie'));
 assert.deepEqual(x.calls.slice(2).map(c=>c.url.split('/').at(-1)),['ju17_buyer_email_policy','verify','user','ju17_register_verified_buyer']);
 assert.deepEqual(x.calls[3].data,{email,token:'123456',type:'email'});
 const last=x.calls.at(-1);assert.deepEqual(last.data,{p_uid:id,p_email:email,p_allow_public:true});
 assert.equal(last.headers.apikey,env.JUSTUS_SERVER_SECRET);assert.equal(x.calls[3].headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
 assert.deepEqual(await r.json(),{user:{id,email}});
});
test('approved existing buyer recovery works with public registration switched off',async()=>{
 const x=fixture({signup:false,policy:'approved'});
 assert.equal((await x.send()).status,200);assert.equal(x.calls[1].data.create_user,false);
 assert.equal((await x.verify()).status,200);assert.equal(x.calls.at(-1).data.p_allow_public,false);
});
test('disabled new registrations and blocked admin/removed/internal accounts get no OTP or session',async()=>{
 for(const opts of [{signup:false,policy:'new'},{signup:true,policy:'blocked'},{signup:false,policy:'blocked'}]){
  const x=fixture(opts);assert.equal((await x.send()).status,200);
  assert.equal((await x.verify()).status,401);
  assert.ok(x.calls.every(c=>c.url.endsWith('ju17_buyer_email_policy')));
 }
});
test('invalid OTP, unconfirmed email, mismatched email and denied enrollment cannot create a session',async()=>{
 for(const opts of [{verifyStatus:403},{confirm:false},{authEmail:'other@example.com'},{registered:false},{registerStatus:500}]){
  const x=fixture(opts),r=await x.verify();assert.ok(r.status>=400);
  assert.equal(r.headers.get('set-cookie'),null);
  if(opts.verifyStatus||opts.confirm===false||opts.authEmail)assert.ok(!x.calls.some(c=>c.url.endsWith('ju17_register_verified_buyer')));
 }
});
test('SMTP rejection is surfaced without leaking provider response',async()=>{
 for(const status of [429,500,400]){
  const x=fixture({sendStatus:status}),r=await x.send();assert.equal(r.status,status===429?429:503);
  const response=await r.json();assert.ok(response.error);assert.ok(!response.error.includes('mock'));
 }
});
test('cross-source email code requests are bounded',async()=>{
 const x=fixture();
 for(let i=0;i<3;i++)assert.equal((await x.send('source-'+i)).status,200);
 assert.equal((await x.send('another-source')).status,429);
 assert.equal(x.calls.filter(c=>c.url.endsWith('/otp')).length,3);
});
test('migration permits only backend enrollment and never grants paid access or a trial on registration',async()=>{
 const sql=await readFile(new URL('../database/22-public-buyer-registration.sql',import.meta.url),'utf8');
 assert.match(sql,/revoke all on function public\.ju17_buyer_email_policy\(text\),public\.ju17_register_verified_buyer\(uuid,text,boolean\) from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function public\.ju17_buyer_email_policy\(text\),public\.ju17_register_verified_buyer\(uuid,text,boolean\) to service_role/);
 const policy=sql.split('create or replace function public.ju17_register_verified_buyer')[0];
 for(const blocked of ['ju9_manual_admins','ju16_removed_users','justus_internal_partner','ju9_accounts','ju10_grants'])assert.ok(policy.includes(blocked));
 const enroll=sql.split('create or replace function public.ju17_register_verified_buyer')[1].split('revoke all')[0];
 assert.match(enroll,/u\.email_confirmed_at is not null/);assert.match(enroll,/p_allow_public is distinct from true/);
 assert.match(enroll,/insert into public\.ju15_approved_owners/);
 assert.doesNotMatch(enroll,/insert into public\.(ju10_grants|ju16_pending_access|ju9_manual_admins|ju9_members|ju10_logins)/);
 assert.match(sql,/select pa\.plan,pa\.days into v_requested_plan,v_requested_days/);
 assert.doesNotMatch(sql,/\(select plan from public\.ju16_pending_access/);
 assert.doesNotMatch(sql,/delete from|drop table/i);
 const existing=await readFile(new URL('../database/20-permanent-accounts.sql',import.meta.url),'utf8');
 assert.match(existing,/\(select count\(\*\) from public\.ju10_grants\)>=50/);
});
