import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeAccountManager} from '../server/accounts.mjs';
import {authPassword} from '../server/credentials.mjs';
import {makeSessionBridge} from '../server/session.mjs';
const buyer='11111111-1111-4111-8111-111111111111',partner='22222222-2222-4222-8222-222222222222',operator='33333333-3333-4333-8333-333333333333';
const env={JUSTUS_LOCAL_ENABLED:'true',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_SERVER_SECRET:'sb_secret_mock',JUSTUS_PASSWORD_PEPPER:'b'.repeat(64)};
const c={base:env.SUPABASE_URL},s={user:{id:buyer}};
const input={action:'create-partner',username:'Partner_1',display:'Partner',password:'0123',confirmPassword:'0123',authorized:true};
const respond=(v,status=200)=>({r:Response.json(v,{status}),value:v});
test('buyer directly creates a single permanent Auth identity using a chosen 4-character password',async()=>{
 const order=[];let payload;
 const h=makeAccountManager({env,fetcher:async(url,o)=>{order.push('Auth');assert.equal(o.headers.apikey,env.JUSTUS_SERVER_SECRET);payload=JSON.parse(o.body);return Response.json({id:partner})}});
 const result=await h(c,s,input,async(name,args)=>{
  order.push(name);
  if(name==='ju16_partner_available'){assert.deepEqual(args,{p_owner:buyer,p_username:'partner_1'});return respond(true)}
  assert.equal(name,'ju16_attach_partner');assert.deepEqual(args,{p_owner:buyer,p_username:'partner_1',p_display:'Partner',p_authorized:true,p_uid:partner});return respond(null)
 });
 assert.deepEqual(order,['ju16_partner_available','Auth','ju16_attach_partner']);
 assert.equal(result.ok,true);assert.match(payload.email,/@accounts\.justus\.invalid$/);
 assert.equal(payload.email_confirm,true);assert.equal(payload.password,authPassword(env,payload.email,'0123'));
 assert.notEqual(payload.password,'0123');assert.deepEqual(payload.app_metadata,{justus_internal_partner:true,ju16_owner_id:buyer,ju16_provisioned_by:buyer});
 assert.doesNotMatch(JSON.stringify(result),/0123|email|token|password/);
});
test('permission, password validation and active room checks prevent provisioning',async()=>{
 let created=0;const h=makeAccountManager({env,fetcher:async()=>{created++;throw Error('unexpected')}});
 for(const data of [{...input,authorized:false},{...input,password:'123',confirmPassword:'123'},{...input,confirmPassword:'0124'},{...input,username:'bad username'}]){
  assert.equal((await h(c,s,data,async()=>{throw Error('unexpected')})).status,400)
 }
 assert.equal((await h(c,s,{...input,ownerId:operator},async()=>respond(false))).status,409);
 assert.equal(created,0);
});
test('admin provisions a buyer only after approved MFA check; actual email still needs verification',async()=>{
 let payload,created=0;const h=makeAccountManager({env,fetcher:async(url,o)=>{created++;payload=JSON.parse(o.body);return Response.json({id:buyer})}});
 const data={action:'add-buyer',email:'Buyer@example.com',plan:'premium',days:30,reason:'Manual grant'};
 assert.equal((await h(c,{user:{id:operator}},data,async()=>respond(false))).status,403);assert.equal(created,0);
 const result=await h(c,{user:{id:operator}},data,async(name,args)=>{
  if(name==='ju16_admin_can_manage')return respond(true);
  assert.equal(name,'ju16_admin_add_buyer');assert.deepEqual(args,{p_plan:'premium',p_days:30,p_reason:'Manual grant',p_uid:buyer});return respond(null)
 });
 assert.equal(result.ok,true);assert.equal(payload.email,'buyer@example.com');assert.equal(payload.email_confirm,false);
 assert.equal(payload.app_metadata.ju16_provisioned_by,operator);
 assert.doesNotMatch(JSON.stringify(result),/password|token|buyer@example/);
});
test('definite attach rejection cleans up unlinked Auth account; ambiguous failure does not delete',async()=>{
 for(const status of [400,503]){
  const calls=[];const h=makeAccountManager({env,fetcher:async(url,o)=>{calls.push(o.method);return o.method==='DELETE'?Response.json({}):Response.json({id:partner})}});
  const r=await h(c,s,input,async name=>name==='ju16_partner_available'?respond(true):respond({},status));
  assert.equal(r.ok,undefined);assert.deepEqual(calls,status===400?['POST','DELETE']:['POST']);
 }
});
test('account setup endpoint requires a verified session and matching user identity',async()=>{
 const origin='http://127.0.0.1:5173',token='e30.'+Buffer.from(JSON.stringify({sub:buyer,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.sig';
 const h=makeSessionBridge({env,login:async()=>Response.json({access_token:token,refresh_token:'refresh'}),fetcher:async url=>{if(url.endsWith('/auth/v1/user'))return Response.json({id:buyer,email:'buyer@example.com'});throw Error('unexpected') }});
 const req=(path,data,cookie)=>new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
 assert.equal((await h(req('/api/accounts',{...input,userId:buyer}))).status,401);
 const signed=await h(req('/api/chat-auth',{}));const cookie=signed.headers.get('set-cookie').split(';')[0];
 assert.equal((await h(req('/api/accounts',{...input,userId:operator},cookie))).status,401);
});
test('migration revokes invitation/activation, protects removal, keeps room history and audits operations',async()=>{
 const sql=await readFile(new URL('../database/20-permanent-accounts.sql',import.meta.url),'utf8');
 assert.match(sql,/delete from public\.ju10_logins where user_id is null/);
 assert.match(sql,/revoke all on function public\.ju15_create_partner_invite/);
 assert.match(sql,/public\.ju15_admin_allowed\(\)/);
 assert.match(sql,/for update/);assert.match(sql,/raw_app_meta_data->>'ju16_owner_id'=p_owner::text/);
 assert.match(sql,/ju16_partner_authorizations/);assert.match(sql,/ju16_login_budget/);
 assert.match(sql,/ju16_removed_users/);assert.match(sql,/ju16_account_audit/);
 assert.doesNotMatch(sql,/delete from (auth\.users|public\.ju9_messages|public\.ju9_members|public\.ju9_spaces)/);
 assert.match(sql,/commit;\s*$/);
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/First-time partner setup|ju15_create_partner_invite|activateForm/);
 for(const label of ['Create permanent partner account','Add buyer','Remove buyer','Remove partner','Restore partner','Change my password'])assert.ok(app.includes(label),label);
});
