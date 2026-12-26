// Device-to-device ECDH P-256 + HKDF-SHA256 + AES-GCM envelope.
// Account-authenticated first device trust (TOFU); compare fingerprints out of band
// when approving additional devices. Not a ratchet or independently audited protocol.
import {importRoomCode,generateRoomCode} from './room-crypto.js';
const te=new TextEncoder(),td=new TextDecoder('utf-8',{fatal:true});
const b64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const raw=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const context=(space,sender,recipient)=>te.encode(JSON.stringify(['JustUs20 envelope v1',space,sender,recipient]));
async function shared(privateKey,publicKey,ctx){
 const bytes=raw(publicKey);
 if(bytes.length!==65||bytes[0]!==4)throw Error('Invalid device public key.');
 const pub=await crypto.subtle.importKey('raw',bytes,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const bits=await crypto.subtle.deriveBits({name:'ECDH',public:pub},privateKey,256);
 const master=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
 new Uint8Array(bits).fill(0);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:ctx,info:te.encode('JustUs20 key envelope')},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function sealed(key,bytes,aad){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,bytes));
 const out=new Uint8Array(iv.length+data.length);out.set(iv);out.set(data,iv.length);return b64(out);
}
async function opened(key,value,aad){
 const bytes=raw(value);if(bytes.length!==71)throw Error('Invalid envelope.');
 return td.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:aad},key,bytes.slice(12)));
}
export async function createDevice(){
 const keys=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
 return {id:crypto.randomUUID(),privateKey:keys.privateKey,publicKey:b64(new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey))),vault:await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])};
}
export async function wrapRoomCode(device,target,space,code){
 await importRoomCode(code,space);
 const ctx=context(space,device.id,target.id);
 return sealed(await shared(device.privateKey,target.public_key,ctx),te.encode(code),ctx);
}
export async function unwrapRoomCode(device,envelope,space){
 const ctx=context(space,envelope.sender_id,device.id);
 return opened(await shared(device.privateKey,envelope.public_key,ctx),envelope.wrapped_key,ctx);
}
export async function fingerprint(publicKey){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',raw(publicKey)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').slice(0,24).match(/.{4}/g).join(' ');
}
const openDb=()=>new Promise((resolve,reject)=>{
 const req=indexedDB.open('just-us-device-20',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('keys');
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('Device storage unavailable.'));
});
async function dbOp(mode,fn){
 const db=await openDb();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('keys',mode);const req=fn(tx.objectStore('keys'));let value;
  req.onsuccess=()=>{value=req.result};tx.oncomplete=()=>resolve(value);
  tx.onerror=tx.onabort=()=>reject(Error('Device storage unavailable.'));
 })}finally{db.close()}
}
const get=k=>dbOp('readonly',s=>s.get(k));
const put=(k,v)=>dbOp('readwrite',s=>s.put(v,k));
const browserStore={get,put,add:(k,v)=>dbOp('readwrite',s=>s.add(v,k))};
async function deviceFor(uid,space,store){
 const key='device:'+uid+':'+space;let device=await store.get(key);
 if(!device){
  const candidate=await createDevice();
  try{await store.add(key,candidate);device=candidate}catch{device=await store.get(key)}
 }
 if(!device?.privateKey||!device.vault)throw Error('Cannot open secure device storage. Use a supported browser.');
 return device;
}
export async function createRoomDevice(rpc,{uid,space,owner,store=browserStore}){
 const device=await deviceFor(uid,space,store),storage='room:'+uid+':'+space;
 const vaultContext=te.encode(JSON.stringify(['JustUs20 storage',uid,space,device.id]));
 await rpc('ju20_device_register',{p_space:space,p_device:device.id,p_public:device.publicKey});
 let code=null;
 const save=async(candidate,expected)=>{
  const imported=await importRoomCode(candidate,space);
  if(imported.commitment!==expected)throw Error('The recovery key does not match this room.');
  await store.put(storage,await sealed(device.vault,te.encode(candidate),vaultContext));code=candidate;return imported;
 };
 const list=()=>rpc('ju20_device_list',{p_space:space,p_device:device.id});
 const status=()=>rpc('ju18_room_crypto_status',{p_space:space});
 const unlock=async()=>{
  let expected=await status();
  let stored=await store.get(storage),candidate=null;
  if(stored){try{candidate=await opened(device.vault,stored,vaultContext);if(expected&&(await importRoomCode(candidate,space)).commitment===expected){code=candidate;return importRoomCode(candidate,space)}}catch{candidate=null}}
  // An owner device may initialize a new room only. Never overwrite a commitment.
  if(!expected&&owner){
   {
    // Atomic creation avoids cross-tab overwriting of a pending initial key.
    if(!candidate){
     const proposed=generateRoomCode(),wrapped=await sealed(device.vault,te.encode(proposed),vaultContext);
     try{await store.add(storage,wrapped);candidate=proposed}
     catch{candidate=await opened(device.vault,await store.get(storage),vaultContext)}
    }
    const imported=await importRoomCode(candidate,space);
    expected=await rpc('ju18_room_crypto_init',{p_space:space,p_commitment:imported.commitment});
    if(expected===imported.commitment){code=candidate;return imported}
   }
  }
  if(expected){const roster=await list();for(const e of roster.envelopes){try{return await save(await unwrapRoomCode(device,e,space),expected)}catch{}}}
  return null;
 };
 const restore=async(candidate)=>save(candidate,await status());
 const share=async(target)=>{
  if(!code)throw Error('Unlock this device before approving another.');
  const roster=await list();const current=roster.devices.find(d=>d.id===target.id&&d.public_key===target.public_key);
  if(!current||current.id===device.id)throw Error('Device changed. Check the fingerprint again.');
  await rpc('ju20_device_share',{p_space:space,p_sender:device.id,p_recipient:current.id,p_wrapped:await wrapRoomCode(device,current,space,code)});
 };
 const autoShare=async()=>{
  if(!code)return;
  const roster=await list();
  for(const target of roster.devices){
   if(target.user_id!==uid&&target.first&&!target.sent&&target.id!==device.id)await share(target);
  }
 };
 return {device,unlock,restore,list,share,autoShare,fingerprint:()=>fingerprint(device.publicKey),recovery:()=>code};
}

 // Optional read-only access to an already saved legacy key. Never creates or shares keys.
export async function readStoredRoomKey({uid,space,store=browserStore}){
 try{
  const device=await store.get('device:'+uid+':'+space);
  if(!device?.vault)return null;
  const stored=await store.get('room:'+uid+':'+space);if(!stored)return null;
  const context=te.encode(JSON.stringify(['JustUs20 storage',uid,space,device.id]));
  return (await importRoomCode(await opened(device.vault,stored,context),space)).key;
 }catch{return null}
}
