import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ADMIN_READS,loadAdminReads} from '../public/app.js';
import {operationLimiter} from '../server/limits.mjs';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('admin dashboard never exceeds the actual five-operation server limiter and completes all datasets',async()=>{
 const limit=operationLimiter();let running=0,peak=0;const completed=[];
 const results=await loadAdminReads(async name=>{
  const done=limit('admin',name);assert.ok(done,'operation unexpectedly rate limited');
  running++;peak=Math.max(peak,running);
  try{await new Promise(r=>setTimeout(r,3));return name===ADMIN_READS.activity?{online_users:7}:[]}
  finally{running--;done()}
 },{onResult:(key,result)=>completed.push([key,result.ok])});
 assert.equal(peak,2);assert.equal(completed.length,Object.keys(ADMIN_READS).length);
 assert.ok(completed.every(([,ok])=>ok));assert.equal(results.activity.value.online_users,7);
});
test('admin failures and malformed responses are isolated from other results',async()=>{
 const results=await loadAdminReads(async name=>{
  if(name===ADMIN_READS.accounts)throw Error('rate limited');
  if(name===ADMIN_READS.feedback)return null;
  return name===ADMIN_READS.activity?{online_users:2}:[];
 });
 assert.equal(results.accounts.ok,false);assert.match(results.accounts.error,/rate limited/);
 assert.equal(results.feedback.ok,false);assert.equal(results.activity.ok,true);assert.equal(results.payments.ok,true);
});
test('leaving admin stops queued reads and suppresses callbacks after sign out',async()=>{
 let active=true,called=0,drawn=0;
 await loadAdminReads(async()=>{called++;active=false;return []},{active:()=>active,onResult:()=>drawn++});
 assert.equal(called,1);assert.equal(drawn,0);
});
test('direct receipt submission is locked, priced, pending-only and cannot grant access or require an invitation',()=>{
 const sql=source('database/36-direct-payments.sql');
 const receipt=sql.split('function public.ju19_submit_payment(')[1].split('end $$;')[0];
 assert.match(receipt,/ju23_buyer_ready/);assert.match(receipt,/for update/);assert.match(receipt,/status='pending'/);assert.match(receipt,/p_quote_amount is distinct from expected/);assert.match(receipt,/insert into public\.ju18_payments/);
 assert.doesNotMatch(receipt,/purchase_requests|update public\.ju10_grants/);
 const refund=sql.split('function public.ju24_admin_record_refund(')[1].split('end $$;')[0];
 assert.match(refund,/ju15_admin_allowed/);assert.match(refund,/p.status<>'rejected'/);assert.match(refund,/p.refunded_at is not null/);assert.match(refund,/for update/);
 assert.doesNotMatch(refund,/update public\.ju10_grants/);
 assert.match(sql,/revoke all on function public\.ju23_purchase_status/);
 assert.doesNotMatch(sql,/delete from|drop table/i);
});
test('combined setup saves consent and only creates partner after permanent owner login and active space',()=>{
 const app=source('public/app.js'),setup=app.split('function completeOwnerSetup')[1].split('async function submitLegalAcceptance')[0];
 assert.match(setup,/partnerFields\(\)/);assert.match(setup,/different usernames/);
 const actions=['ju10_owner_consent','submitLegalAcceptance()','/api/session/password','ju10_choose_username','ju10_start_trial','/api/accounts'];
 for(let n=1;n<actions.length;n++)assert.ok(setup.indexOf(actions[n])>setup.indexOf(actions[n-1]),actions[n]);
 assert.match(setup,/latest.member_count===1&&!latest.partner/);assert.doesNotMatch(setup,/localStorage|sessionStorage/);
});
