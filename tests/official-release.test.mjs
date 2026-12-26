import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PAYMENT_PLANS,paymentLink,validReference} from '../public/payments.js';
import {generateRoomCode,importRoomCode,encryptText,decryptText,encryptMedia,decryptMedia,encryptedRoomRpc} from '../public/room-crypto.js';
import {loadDeployment} from '../server/deployment.mjs';
const room='space-1',alice='user-a',bob='user-b';
test('exact prices, reference format and UPI links',()=>{
 assert.deepEqual(PAYMENT_PLANS,{basic:49,premium:99});
 for(const [plan,price] of Object.entries(PAYMENT_PLANS)){
  const u=new URL(paymentLink('merchant@upi',plan));assert.equal(u.protocol,'upi:');assert.equal(u.searchParams.get('pa'),'merchant@upi');assert.equal(u.searchParams.get('am'),price.toFixed(2));assert.equal(u.searchParams.get('cu'),'INR');
 }
 assert.equal(validReference('001234567890'),true);assert.equal(validReference('1234'),false);assert.equal(validReference('abcdef123456'),false);
 assert.throws(()=>paymentLink('merchant@upi','free'));assert.throws(()=>paymentLink('malicious?<@upi','basic'));
});
test('checkout fails closed without complete operator contact and explicit enablement',()=>{
 const env={SUPABASE_URL:'https://sample.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',JUSTUS_UPI_ID:'merchant@upi',JUSTUS_UPI_ENABLED:'true'};
 assert.equal(loadDeployment(env).publicConfig.paymentsEnabled,false);
 const valid={...env,JUSTUS_GRIEVANCE_NAME:'Example Officer',JUSTUS_GRIEVANCE_EMAIL:'safety@example.com',JUSTUS_SUPPORT_EMAIL:'support@example.com',JUSTUS_BUSINESS_NAME:'Example Business',JUSTUS_BUSINESS_ADDRESS:'Example address'};
 assert.equal(loadDeployment(valid).publicConfig.paymentsEnabled,true);
 assert.equal(loadDeployment({...valid,JUSTUS_UPI_ENABLED:'false'}).publicConfig.upiId,'');
});
test('room secrets are random, room-bound and interoperable across two devices',async()=>{
 const code=generateRoomCode();assert.match(code,/^[A-Za-z0-9_-]{43}$/);
 assert.notEqual(code,generateRoomCode());
 const a=await importRoomCode(code,room),b=await importRoomCode(code,room);
 assert.equal(a.commitment,b.commitment);assert.equal(a.key.extractable,false);
 assert.notEqual(a.commitment,(await importRoomCode(code,'other-room')).commitment);
 const body='Hi ❤️ Malayalam മലയാളം';
 const sealed=await encryptText(a.key,room,alice,body);
 assert.ok(!sealed.includes(body));assert.notEqual(sealed,await encryptText(a.key,room,alice,body));
 assert.equal(await decryptText(b.key,room,alice,sealed),body);
 await assert.rejects(()=>decryptText(b.key,room,bob,sealed));
 await assert.rejects(()=>decryptText(b.key,'other-room',alice,sealed));
 const wrong=await importRoomCode(generateRoomCode(),room);
 await assert.rejects(()=>decryptText(wrong.key,room,alice,sealed));
 const pos=sealed.length-5;const tampered=sealed.slice(0,pos)+(sealed[pos]==='A'?'B':'A')+sealed.slice(pos+1);
 await assert.rejects(()=>decryptText(b.key,room,alice,tampered));
});
test('photo and voice bytes round trip and reject mismatched authenticated metadata',async()=>{
 const code=generateRoomCode(),a=await importRoomCode(code,room),b=await importRoomCode(code,room);
 for(const [kind,mime] of [['photo','image/jpeg'],['voice','audio/webm']]){
  const bytes=crypto.getRandomValues(new Uint8Array(300));const encrypted=await encryptMedia(a.key,room,alice,kind,mime,bytes);
  assert.notEqual(encrypted,Buffer.from(bytes).toString('base64'));
  assert.deepEqual(await decryptMedia(b.key,room,alice,kind,mime,encrypted,true),bytes);
  await assert.rejects(()=>decryptMedia(b.key,room,bob,kind,mime,encrypted,true));
 }
});
test('content RPC wrapper sends ciphertext, decrypts on sync, preserves calls and labels legacy',async()=>{
 const a=await importRoomCode(generateRoomCode(),room);
 const sent=[];const api=async(name,args)=>{sent.push([name,args]);if(name==='ju11_sync')return {access:true,messages:[{id:1,sender_id:alice,body:sent[0][1].p_body},{id:2,sender_id:bob,body:'legacy'}]};return true};
 const wrapped=encryptedRoomRpc(api,{space:room,userId:alice,key:a.key});
 await wrapped('ju9_send',{p_space:room,p_body:'secret message'});
 assert.match(sent[0][1].p_body,/^ju18e1:/);assert.ok(!sent[0][1].p_body.includes('secret message'));
 const result=await wrapped('ju11_sync',{p_space:room});assert.equal(result.messages[0].body,'secret message');assert.equal(result.messages[1].legacy,true);
 await wrapped('ju11_call_start',{p_space:room,p_mode:'audio'});assert.deepEqual(sent.at(-1),['ju11_call_start',{p_space:room,p_mode:'audio'}]);
});
test('migration defines database-controlled amounts, unique references, atomic guarded approval, policy and crypto checks',async()=>{
 const sql=await readFile(new URL('../database/24-official-release.sql',import.meta.url),'utf8');
 for(const pattern of [/reference text not null unique/,/generated always as/,/status='pending'/,/p_bank_amount is distinct from p.amount/,/for update/,/interval '30 days'/,/public.ju15_admin_allowed\(\)/,/public.ju18_has_accepted\(x.user_id\)/,/coalesce\(pending.days,2\)/,/Encrypted message required/,/Encrypted media required/,/commitment text not null/])assert.match(sql,pattern);
});
test('affordable plan upgrade preserves historical payment amounts and denies stale quote submissions',async()=>{
 const sql=await readFile(new URL('../database/26-affordable-plans.sql',import.meta.url),'utf8');
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const terms=await readFile(new URL('../public/terms.html',import.meta.url),'utf8');
 assert.match(sql,/alter column amount drop expression/);
 assert.doesNotMatch(sql,/update\s+public\.ju18_payments\s+set\s+amount/i);
 assert.match(sql,/expected:=case when p_plan='basic' then 49 else 99 end/);
 assert.match(sql,/p_quote_amount is distinct from expected/);
 assert.match(sql,/values\(uid,p_plan,expected,p_reference\)/);
 assert.match(sql,/revoke all on function public\.ju18_submit_payment\(text,text\)/);
 assert.match(sql,/set enabled=false/);
 for(const text of [app,terms]){assert.match(text,/₹49/);assert.match(text,/₹99/);assert.doesNotMatch(text,/₹199/)}
 assert.match(app,/ju19_submit_payment/);
});
