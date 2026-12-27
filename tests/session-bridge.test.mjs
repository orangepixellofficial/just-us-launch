import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSessionBridge} from '../server/session.mjs';
const base='http://127.0.0.1:5173';
const env={JUSTUS_LOCAL_ENABLED:'true',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'};
const token=(id,exp=3600)=>'x.'+Buffer.from(JSON.stringify({sub:id,exp})).toString('base64url')+'.x';
function setup({expired=false,failOnce=false,unauthOnce=false,rateLimit=false,clockSkew=0,refreshNetwork=false,checkoutAllowed=false,envOverride={}}={}){
 let refreshes=0,ops=0,now=1000000+clockSkew;const calls=[];const dates={date:new Date(1000000).toUTCString()};
 const handler=makeSessionBridge({env:{...env,...envOverride},clock:()=>now,login:async req=>{const data=await req.json();return Response.json({access_token:token(data.username,expired?999:3600),refresh_token:'r-'+data.username})},fetcher:async(url,opts)=>{
  calls.push({url,opts});
  const a=opts.headers.Authorization?.slice(7);
  if(url.endsWith('/auth/v1/user'))return Response.json({id:JSON.parse(Buffer.from(a.split('.')[1],'base64url')).sub},{headers:dates});
  if(url.includes('grant_type=refresh_token')){refreshes++;if(refreshNetwork&&refreshes===1)throw Object.assign(Error('test network'),{cause:{code:'ECONNRESET'}});if(rateLimit&&refreshes===1)return Response.json({code:'over_request_rate_limit'},{status:429,headers:{...dates,'retry-after':'120'}});const id=JSON.parse(opts.body).refresh_token.slice(2);return Response.json({access_token:token(id,7200),refresh_token:'r-'+id,user:{id}},{headers:dates})}
  if(url.endsWith('/ju24_checkout_allowed'))return Response.json(checkoutAllowed);
  if(url.includes('/rest/v1/rpc/')){ops++;if(unauthOnce&&ops===1)return Response.json({code:'PGRST301',message:'JWT expired'},{status:401});if(failOnce&&ops===1)return Response.json({code:'42501',message:'permission denied for function ju11_sync'},{status:403});return Response.json({access:true})}
  return Response.json({});
 }});
 const req=(path,data,cookie)=>handler(new Request(base+path,{...(data!==undefined?{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})}}:{headers:cookie?{cookie}:{}})}));
 async function sign(username){const r=await req('/api/chat-auth',{username});assert.equal(r.status,200);assert.deepEqual(await r.json(),{user:{id:username,email:null}});const h=r.headers.get('set-cookie');assert.match(h,/HttpOnly; SameSite=Strict/);return h.split(';')[0]}
 return{req,sign,calls,advance:ms=>{now+=ms},refreshCount:()=>refreshes,opCount:()=>ops};
}
test('sessions survive page refresh, are isolated per browser, and never use service key',async()=>{
 const x=setup(),a=await x.sign('amal'),b=await x.sign('izza');assert.notEqual(a,b);
 assert.deepEqual(await (await x.req('/api/session',undefined,a)).json(),{user:{id:'amal',email:null}});
 assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'amal'},a)).status,200);
 assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'izza'},b)).status,200);
 assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'izza'},a)).status,401);
 assert.equal((await x.req('/api/rpc',{name:'ju10_login_target',args:{},userId:'amal'},a)).status,404);
 assert.equal(x.opCount(),2);
 for(const c of x.calls)assert.equal(c.opts.headers.apikey,'sb_publishable_test');
});
test('one refresh shared across simultaneous sync and reaction',async()=>{
 const x=setup({expired:true}),a=await x.sign('amal');
 const results=await Promise.all(['ju11_sync','ju11_react','ju9_send'].map(name=>x.req('/api/rpc',{name,args:{},userId:'amal'},a)));
 assert.ok(results.every(r=>r.status===200));assert.equal(x.refreshCount(),1);assert.equal(x.opCount(),3);
});
test('database permission error never refreshes or replays a request',async()=>{
 const x=setup({failOnce:true}),a=await x.sign('amal');assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'amal'},a)).status,403);
 assert.equal(x.refreshCount(),0);assert.equal(x.opCount(),1);
 const y=setup({failOnce:true}),b=await y.sign('izza');assert.equal((await y.req('/api/rpc',{name:'ju11_react',args:{},userId:'izza'},b)).status,403);assert.equal(y.opCount(),1);
});
test('actual JWT rejection retries an eligible read once, never a mutation',async()=>{
 const x=setup({unauthOnce:true}),a=await x.sign('amal');assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'amal'},a)).status,200);assert.equal(x.refreshCount(),1);assert.equal(x.opCount(),2);
 const y=setup({unauthOnce:true}),b=await y.sign('izza');assert.equal((await y.req('/api/rpc',{name:'ju11_react',args:{},userId:'izza'},b)).status,401);assert.equal(y.refreshCount(),0);assert.equal(y.opCount(),1);
});
test('429 blocks repeated token refreshes from both accounts until Retry-After',async()=>{
 const x=setup({expired:true,rateLimit:true}),a=await x.sign('amal'),b=await x.sign('izza');
 const call=(id,c)=>x.req('/api/rpc',{name:'ju11_sync',args:{},userId:id},c);
 const r=await call('amal',a);assert.equal(r.status,429);assert.equal((await r.json()).code,'AUTH_RATE_LIMITED');
 for(let i=0;i<10;i++){assert.equal((await call('amal',a)).status,429);assert.equal((await call('izza',b)).status,429)}
 assert.equal(x.refreshCount(),1);x.advance(119000);assert.equal((await call('izza',b)).status,429);assert.equal(x.refreshCount(),1);
 x.advance(1000);assert.equal((await call('izza',b)).status,200);assert.equal(x.refreshCount(),2);assert.equal(x.opCount(),1);
});
test('clock skew does not trigger an immediate refresh',async()=>{
 const x=setup({clockSkew:24*3600*1000}),a=await x.sign('amal');
 for(let i=0;i<10;i++)assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'amal'},a)).status,200);
 assert.equal(x.refreshCount(),0);
});
test('failed token network request backs off instead of repeatedly refreshing',async()=>{
 const x=setup({expired:true,refreshNetwork:true}),a=await x.sign('amal');
 const call=()=>x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'amal'},a);
 for(let i=0;i<5;i++)assert.equal((await call()).status,503);
 assert.equal(x.refreshCount(),1);x.advance(30000);assert.equal((await call()).status,200);assert.equal(x.refreshCount(),2);
});
test('logout closes only that local browser session; invalid cookies fail closed',async()=>{
 const x=setup(),a=await x.sign('amal'),b=await x.sign('izza');assert.equal((await x.req('/api/session/logout',{userId:'amal'},a)).status,200);
 assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'amal'},a)).status,401);
 assert.equal((await x.req('/api/rpc',{name:'ju11_sync',args:{},userId:'izza'},b)).status,200);
});
test('standard-chat bridge forwards authenticated writes and reads, including large media, never service credentials',async()=>{
 const x=setup(),a=await x.sign('amal');
 for(const [name,args] of [['ju21_legal_status',{}],['ju21_accept',{p_adult:true,p_terms:true,p_privacy:true}],['ju21_room_ready',{p_space:'room'}],['ju21_sync',{p_space:'room'}],['ju21_send',{p_space:'room',p_body:'hi'}],['ju21_edit',{p_id:1,p_body:'edit'}],['ju21_send_media',{p_space:'room',p_data:'A'.repeat(70000)}]]){
  assert.equal((await x.req('/api/rpc',{name,args,userId:'amal'},a)).status,200,name);
 }
 assert.equal((await x.req('/api/rpc',{name:'ju21_send',args:{p_body:'hi'},userId:'amal'})).status,401);
 for(const c of x.calls)assert.equal(c.opts.headers.apikey,'sb_publishable_test');
});

test('payee is returned only to a signed-in checkout-eligible owner with collection enabled',async()=>{
 const paymentEnv={JUSTUS_UPI_ENABLED:'true',JUSTUS_RELEASE_APPROVED:'true',JUSTUS_UPI_ID:'merchant@upi',JUSTUS_BUSINESS_NAME:'Example',JUSTUS_BUSINESS_ADDRESS:'Example address',JUSTUS_GRIEVANCE_NAME:'Example',JUSTUS_GRIEVANCE_EMAIL:'help@example.com',JUSTUS_SUPPORT_EMAIL:'help@example.com'};
 const x=setup({checkoutAllowed:true,envOverride:paymentEnv});
 const call=(x,c)=>x.req('/api/rpc',{name:'ju24_checkout_allowed',args:{p_plan:'basic'},userId:'buyer'},c);
 assert.equal((await call(x)).status,401);
 const a=await x.sign('buyer');
 const r=await call(x,a);assert.equal(r.status,200);assert.deepEqual(await r.json(),{data:{upiId:'merchant@upi'}});
 for(const opts of [{checkoutAllowed:false,envOverride:paymentEnv},{checkoutAllowed:true,envOverride:{...paymentEnv,JUSTUS_UPI_ENABLED:'false'}},{checkoutAllowed:true,envOverride:{...paymentEnv,JUSTUS_RELEASE_APPROVED:'false'}}]){
  const y=setup(opts),b=await y.sign('buyer'),denied=await call(y,b);
  assert.equal(denied.status,403);assert.ok(!(await denied.text()).includes('merchant@upi'));
 }
});
test('refund recording and admin list require an MFA session',async()=>{
 const x=setup(),a=await x.sign('buyer');
 for(const [name,args] of [['ju18_admin_payments',{}],['ju24_admin_record_refund',{p_id:'someone',p_reference:'123456789012',p_amount:49}]]){
  const r=await x.req('/api/rpc',{name,args,userId:'buyer'},a);
  assert.equal(r.status,403);assert.equal((await r.json()).code,'MFA_REQUIRED');
 }
 assert.equal(x.opCount(),0);
});
