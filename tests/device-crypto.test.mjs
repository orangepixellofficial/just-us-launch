import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDevice,wrapRoomCode,unwrapRoomCode,fingerprint,createRoomDevice} from '../public/device-crypto.js';
import {generateRoomCode,importRoomCode,encryptText,decryptText} from '../public/room-crypto.js';
import {loadDeployment,checkDatabaseReady,checkHostedRelease} from '../server/deployment.mjs';
const space='room',alice='alice',bob='bob';
const memory=()=>{const data=new Map();return {get:async k=>data.get(k),put:async(k,v)=>data.set(k,v),add:async(k,v)=>{if(data.has(k))throw Error('exists');data.set(k,v)},data}};
const service=()=>{
 let commitment=null;const devices=new Map(),envelopes=[],calls=[];
 const forUser=uid=>async(name,p)=>{
  calls.push([name,p]);assert.equal(p.p_space,space);
  if(name==='ju18_room_crypto_status')return commitment;
  if(name==='ju18_room_crypto_init'){assert.equal(uid,alice);return commitment??=p.p_commitment}
  if(name==='ju20_device_register'){
   if(devices.has(p.p_device)){assert.equal(devices.get(p.p_device).user_id,uid);assert.equal(devices.get(p.p_device).public_key,p.p_public);return}
   devices.set(p.p_device,{id:p.p_device,user_id:uid,public_key:p.p_public,first:![...devices.values()].some(d=>d.user_id===uid)});return;
  }
  if(name==='ju20_device_list'){
   assert.equal(devices.get(p.p_device).user_id,uid);
   return {devices:[...devices.values()].map(d=>({...d,sent:envelopes.some(e=>e.sender_id===p.p_device&&e.recipient_id===d.id)})),envelopes:envelopes.filter(e=>e.recipient_id===p.p_device)}
  }
  if(name==='ju20_device_share'){
   assert.equal(devices.get(p.p_sender).user_id,uid);
   envelopes.push({sender_id:p.p_sender,recipient_id:p.p_recipient,public_key:devices.get(p.p_sender).public_key,wrapped_key:p.p_wrapped});return;
  }
  throw Error(name)
 };
 return {forUser,calls,devices,envelopes,setCommitment:v=>commitment=v};
};
test('device envelope roundtrip, private keys nonextractable and room/recipient binding',async()=>{
 const a=await createDevice(),b=await createDevice(),c=await createDevice(),code=generateRoomCode();
 assert.equal(a.privateKey.extractable,false);assert.equal(b.vault.extractable,false);assert.match(a.publicKey,/^[A-Za-z0-9_-]{87}$/);
 assert.match(await fingerprint(a.publicKey),/^[a-f0-9]{4}( [a-f0-9]{4}){5}$/);
 const target={id:b.id,public_key:b.publicKey},wrapped=await wrapRoomCode(a,target,space,code);
 assert.match(wrapped,/^[A-Za-z0-9_-]{95}$/);assert.ok(!wrapped.includes(code));
 const envelope={sender_id:a.id,public_key:a.publicKey,wrapped_key:wrapped};
 assert.equal(await unwrapRoomCode(b,envelope,space),code);
 assert.notEqual(await wrapRoomCode(a,target,space,code),wrapped);
 await assert.rejects(()=>unwrapRoomCode(c,envelope,space));
 await assert.rejects(()=>unwrapRoomCode(b,envelope,'other-room'));
 const tampered=(wrapped[0]==='A'?'B':'A')+wrapped.slice(1);
 await assert.rejects(()=>unwrapRoomCode(b,{...envelope,wrapped_key:tampered},space));
});
test('two first phones provision automatically, history decrypts and reload does not ask for code',async()=>{
 const backend=service(),aStore=memory(),bStore=memory();
 const a=await createRoomDevice(backend.forUser(alice),{uid:alice,space,owner:true,store:aStore});
 const b=await createRoomDevice(backend.forUser(bob),{uid:bob,space,owner:false,store:bStore});
 assert.equal(await b.unlock(),null);
 const ak=await a.unlock();assert.ok(ak);await a.autoShare();
 const bk=await b.unlock();assert.equal(ak.commitment,bk.commitment);
 const message=await encryptText(ak.key,space,alice,'private test');assert.equal(await decryptText(bk.key,space,alice,message),'private test');
 const reload=await createRoomDevice(backend.forUser(bob),{uid:bob,space,owner:false,store:bStore});
 assert.equal((await reload.unlock()).commitment,ak.commitment);
 assert.equal(reload.device.id,b.device.id);
 assert.ok(!JSON.stringify(backend.calls).includes(a.recovery()));
 assert.ok(!JSON.stringify([...aStore.data]).includes(a.recovery()));
});
test('additional device is NOT automatically approved; trusted browser can approve it',async()=>{
 const backend=service(),a=await createRoomDevice(backend.forUser(alice),{uid:alice,space,owner:true,store:memory()});
 const b=await createRoomDevice(backend.forUser(bob),{uid:bob,space,owner:false,store:memory()});
 await a.unlock();await a.autoShare();await b.unlock();
 const next=await createRoomDevice(backend.forUser(bob),{uid:bob,space,owner:false,store:memory()});
 await a.autoShare();assert.equal(await next.unlock(),null);
 const target=(await a.list()).devices.find(x=>x.id===next.device.id);assert.equal(target.first,false);
 await a.share(target);assert.equal((await next.unlock()).commitment,(await a.unlock()).commitment);
});
test('legacy encrypted history is preserved and can be restored only with the correct key',async()=>{
 const backend=service(),original=generateRoomCode(),key=await importRoomCode(original,space);
 backend.setCommitment(key.commitment);
 const a=await createRoomDevice(backend.forUser(alice),{uid:alice,space,owner:true,store:memory()});
 assert.equal(await a.unlock(),null);
 await assert.rejects(()=>a.restore(generateRoomCode()));
 assert.equal((await a.restore(original)).commitment,key.commitment);
 const b=await createRoomDevice(backend.forUser(bob),{uid:bob,space,owner:false,store:memory()});
 await a.autoShare();assert.equal((await b.unlock()).commitment,key.commitment);
 assert.ok(!JSON.stringify(backend.calls).includes(original));
 assert.equal(backend.calls.filter(([name])=>name==='ju18_room_crypto_init').length,0);
});
test('security migration uses private tables with RLS, paired membership checks and no raw key columns',async()=>{
 const sql=await readFile(new URL('../database/28-device-encryption.sql',import.meta.url),'utf8');
 assert.match(sql,/revoke all on schema ju20_private from public,anon,authenticated/);
 assert.match(sql,/devices enable row level security/);assert.match(sql,/envelopes enable row level security/);
 assert.equal((sql.match(/not public\.ju11_paired\(p_space\)/g)||[]).length,3);
 assert.match(sql,/user_id=auth.uid\(\)/);assert.match(sql,/first_device boolean/);
 assert.doesNotMatch(sql,/room_code text|private_key text/);
});
test('public release requires stronger new passwords and legal configuration; payment switch fails closed',async()=>{
 const base={SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',JUSTUS_SERVER_SECRET:'sb_secret_test',JUSTUS_PUBLIC_ORIGIN:'https://example.com',JUSTUS_LOCAL_ENABLED:'true',JUSTUS_PASSWORD_PEPPER:'x'.repeat(32),JUSTUS_ALLOW_SIGNUP:'true'};
 const settings=loadDeployment(base,{hosted:true});assert.equal(settings.minPasswordLength,12);assert.throws(()=>checkHostedRelease(base,settings));
 const legal={...base,JUSTUS_RELEASE_APPROVED:'true',JUSTUS_GRIEVANCE_NAME:'Example Officer',JUSTUS_SUPPORT_EMAIL:'support@example.com',JUSTUS_BUSINESS_NAME:'Example Business',JUSTUS_BUSINESS_ADDRESS:'Example address',JUSTUS_UPI_ENABLED:'true',JUSTUS_UPI_ID:'merchant@upi'};
 const enabled=loadDeployment(legal,{hosted:true});checkHostedRelease(legal,enabled);
 await assert.rejects(()=>checkDatabaseReady(legal,enabled,async url=>Response.json(url.endsWith('ju20_release_ready'))),/Payment collection is disabled/);
 await checkDatabaseReady(legal,enabled,async()=>Response.json(true));
});
