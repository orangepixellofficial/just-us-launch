import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadDeployment} from '../server/deployment.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('database/34-purchase-invitations.sql');
const body=name=>sql.split('function public.'+name+'(')[1].split('end $$;')[0];
test('verified public registration permits setup without a purchase request or admin approval',()=>{
 const fn=body('ju17_register_verified_buyer');
 assert.match(fn,/email_confirmed_at is not null/);
 assert.match(fn,/p_allow_public is distinct from true/);
 assert.match(fn,/insert into public.ju15_approved_owners/);
 assert.doesNotMatch(fn,/ju23_private|insert into public.ju10_grants/);
 assert.match(sql,/grant execute on function public.ju17_register_verified_buyer\(uuid,text,boolean\) to service_role/);
});
test('one two-day public trial is independent of purchase approval and cannot restart after expiry',()=>{
 const fn=body('ju10_start_trial');
 assert.match(fn,/ju21_legal_status\(\)/);
 assert.match(fn,/coalesce\(pending.days,2\)/);
 assert.match(fn,/elsif not public.ju9_paid\(uid\)/);
 assert.doesNotMatch(fn,/ju23_private|ju22_private|count\(\*\) from public.ju10_grants/);
});
test('purchase approval requires verified admin and never extends access',()=>{
 const fn=body('ju23_admin_review');
 assert.match(fn,/ju15_admin_allowed\(\)/);
 assert.match(fn,/r.status<>'pending'/);
 assert.match(fn,/update ju23_private.purchase_requests/);
 assert.doesNotMatch(fn,/insert into public.ju15_approved_owners|insert into public.ju10_grants|update public.ju10_grants/);
 assert.match(sql,/alter table ju23_private.purchase_requests enable row level security/);
 assert.match(sql,/revoke all on ju23_private.purchase_requests from public,anon,authenticated/);
});
test('purchase requests are limited to one open plan per owner, no trial mutation',()=>{
 const fn=body('ju23_request_purchase');
 assert.match(fn,/ju23_buyer_ready\(\)/);
 assert.match(fn,/status in \('pending','approved'\)/);
 assert.match(fn,/insert into ju23_private.purchase_requests\(owner_id,plan\)/);
 assert.match(fn,/status='pending'/);
 assert.match(sql,/create unique index if not exists ju23_one_open_purchase/);
 assert.doesNotMatch(fn,/insert into public.ju10_grants|update public.ju10_grants/);
});
test('receipt RPC locks exact approved plan request and consumes it atomically after inserting payment',()=>{
 const fn=body('ju19_submit_payment');
 assert.match(fn,/owner_id=uid and plan=p_plan and status='approved' for update/);
 assert.match(fn,/if invitation is null then raise exception 'Purchase invitation required'/);
 assert.ok(fn.indexOf('insert into public.ju18_payments')<fn.indexOf("set status='submitted'"));
 assert.match(fn,/payment_id=result where id=invitation/);
 assert.match(sql,/status='approved'\),false\)/);
});
test('public configuration never discloses payee even while ready for payments',()=>{
 const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_SERVER_SECRET:'sb_secret_mock',JUSTUS_LOCAL_ENABLED:'true',JUSTUS_PUBLIC_ORIGIN:'https://justus.example.com',JUSTUS_ALLOW_SIGNUP:'true',JUSTUS_RELEASE_APPROVED:'true',JUSTUS_UPI_ENABLED:'true',JUSTUS_UPI_ID:'merchant@upi',JUSTUS_BUSINESS_NAME:'Example',JUSTUS_BUSINESS_ADDRESS:'Example address',JUSTUS_GRIEVANCE_NAME:'Example',JUSTUS_GRIEVANCE_EMAIL:'help@example.com',JUSTUS_SUPPORT_EMAIL:'help@example.com'};
 for(const hosted of [true,false]){
  const config=loadDeployment(env,{hosted});
  assert.equal(config.publicConfig.paymentsEnabled,true);
  assert.equal(config.publicConfig.upiId,'');
  assert.equal(config.legalConfig.upiId,'merchant@upi');
  assert.ok(!JSON.stringify(config.publicConfig).includes('merchant@upi'));
 }
});
test('client starts a free trial without approval, requests purchase approval and uses a plan-specific authenticated checkout',()=>{
 const app=read('public/app.js');
 assert.match(app,/Start free trial/);
 assert.match(app,/Request purchase approval/);
 assert.match(app,/Purchase approval pending/);
 assert.match(app,/Approve purchase/);
 assert.match(app,/rpc\('ju23_checkout_allowed',\{p_plan:plan\}\)/);
 assert.match(app,/paymentLink\(checkout.upiId,chosen\)/);
 assert.doesNotMatch(app,/cfg\.upiId|Invitation requested|ju22_prepare_checkout/);
});
