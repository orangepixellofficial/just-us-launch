// Shared, randomly generated 256-bit room secret. Raw code never sent to the server.
// Just Us 20 delivers encrypted key envelopes via device-crypto.js.
// AES-GCM with fresh 96-bit nonces; AAD binds room, sender, content type and MIME.
// No forward secrecy or independently audited key-exchange protocol. See SECURITY-17.md.
const te=new TextEncoder(),td=new TextDecoder('utf-8',{fatal:true});
const prefix='ju18e1:';
const magic=new Uint8Array([74,85,49,56]);
function b64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
function unb64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
function concat(...parts){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out}
export function generateRoomCode(){return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
export async function importRoomCode(code,space){
 if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code))throw Error('Enter the full 43-character recovery code.');
 const raw=unb64(code.replace(/-/g,'+').replace(/_/g,'/')+'=');
 if(raw.length!==32||b64(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==code)throw Error('Invalid recovery code.');
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',concat(te.encode('JustUs-17 room commitment:'+space+':'),raw)));
 const commitment=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
 // Domain-separate per-space content key with standard HKDF.
 const master=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);raw.fill(0);
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:te.encode(space),info:te.encode('JustUs-17 content v1')},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 return {key,commitment};
}
const aad=(space,sender,kind,mime='')=>te.encode(JSON.stringify(['JustUs-17',space,sender,kind,mime]));
async function seal(key,bytes,context){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context,tagLength:128},key,bytes));
 return concat(iv,cipher);
}
async function open(key,bytes,context){
 if(bytes.length<28)throw Error('Invalid encrypted content.');
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:context,tagLength:128},key,bytes.subarray(12)));
}
export async function encryptText(key,space,sender,text){return prefix+b64(await seal(key,te.encode(text),aad(space,sender,'text')))}
export async function decryptText(key,space,sender,body){
 if(!body.startsWith(prefix))return null;
 return td.decode(await open(key,unb64(body.slice(prefix.length)),aad(space,sender,'text')));
}
export async function encryptMedia(key,space,sender,kind,mime,bytes){
 return b64(concat(magic,await seal(key,bytes,aad(space,sender,kind,mime))));
}
export async function decryptMedia(key,space,sender,kind,mime,data,encrypted){
 const bytes=unb64(data.replace(/\s/g,''));
 if(!encrypted)return bytes;
 if(bytes.length<32||!magic.every((v,i)=>bytes[i]===v))throw Error('Invalid encrypted attachment.');
 return open(key,bytes.subarray(4),aad(space,sender,kind,mime));
}
export function validMediaSignature(mime,b){
 const sig=(offset,bytes)=>bytes.every((x,i)=>b[offset+i]===x);
 const ascii=(offset,t)=>sig(offset,Array.from(t,c=>c.charCodeAt(0)));
 switch(mime){
  case 'image/jpeg':return sig(0,[255,216,255]);
  case 'image/png':return sig(0,[137,80,78,71,13,10,26,10]);
  case 'image/webp':return ascii(0,'RIFF')&&ascii(8,'WEBP');
  case 'audio/webm':return sig(0,[26,69,223,163]);
  case 'audio/ogg':return ascii(0,'OggS');
  case 'audio/mp4':return ascii(4,'ftyp');
  default:return false;
 }
}
// Wrap only content RPCs. Calls, notes, presence and account RPCs are unchanged.
// A failed encryption/decryption never sends plaintext as a fallback.
export function encryptedRoomRpc(rpc,{space,userId,key}){
 let media=new Map(),cache=new Map();
 return async(name,args={})=>{
  if(name==='ju9_send'||(name==='ju9_edit'&&!args.p_delete)){
   if(typeof args.p_body!=='string'||!args.p_body.trim()||args.p_body.length>2000)throw Error('Message must contain 1–2000 characters.');
   return rpc(name,{...args,p_body:await encryptText(key,space,userId,args.p_body)});
  }
  if(name==='ju11_send_media'){
   const bytes=unb64(args.p_data);
   if(!validMediaSignature(args.p_mime,bytes))throw Error('Unsupported or invalid media file.');
   if(bytes.length>2097120)throw Error('Encrypted media must be slightly under 2 MB.');
   return rpc(name,{...args,p_data:await encryptMedia(key,space,userId,args.p_kind,args.p_mime,bytes)});
  }
  if(name==='ju11_get_media'){
   const m=media.get(String(args.p_id));if(!m)throw Error('Attachment context unavailable. Refresh chat.');
   const result=await rpc(name,args);
   if(Boolean(result.encrypted)!==Boolean(m.encrypted))throw Error('Attachment metadata mismatch.');
   const bytes=await decryptMedia(key,space,m.sender_id,m.media_kind,result.mime,result.data,result.encrypted===true);
   if(!validMediaSignature(result.mime,bytes))throw Error('Invalid media file.');
   return {...result,data:b64(bytes)};
  }
  if(name==='ju11_sync'){
   const data=await rpc(name,args);if(!data.access)return data;
   const nextMedia=new Map(),nextCache=new Map();
   const messages=await Promise.all((data.messages||[]).map(async m=>{
    if(m.deleted_at)return m;
    if(m.media_kind){nextMedia.set(String(m.id),m);return {...m,legacy:!m.encrypted}}
    if(!m.body.startsWith(prefix))return {...m,legacy:true};
    const cacheKey=JSON.stringify([m.id,m.sender_id,m.body]);
    try{const body=cache.has(cacheKey)?cache.get(cacheKey):await decryptText(key,space,m.sender_id,m.body);nextCache.set(cacheKey,body);return {...m,body}}
    catch{return {...m,body:'Unable to decrypt this message.',decryptFailed:true}}
   }));
   media=nextMedia;cache=nextCache;return {...data,messages};
  }
  return rpc(name,args);
 };
}
