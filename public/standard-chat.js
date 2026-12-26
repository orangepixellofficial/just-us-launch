// Standard (server-readable) content. Historical encryption is never rewritten.
import {decryptText,decryptMedia,validMediaSignature} from './room-crypto.js';
import {readStoredRoomKey} from './device-crypto.js';
const prefix='ju18e1:';
const from64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
function to64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
export function standardRoomRpc(rpc,{space,userId,loadKey=()=>readStoredRoomKey({uid:userId,space})}){
 let keyRequest,media=new Map(),cache=new Map();
 const oldKey=()=>keyRequest??=new Promise(resolve=>{const timer=setTimeout(()=>resolve(null),1500);Promise.resolve().then(loadKey).then(value=>{clearTimeout(timer);resolve(value)},()=>{clearTimeout(timer);resolve(null)})});
 return async(name,args={})=>{
  if(name==='ju9_send'||name==='ju9_edit'){
   if(!args.p_delete&&(typeof args.p_body!=='string'||!args.p_body.trim()||args.p_body.trim().length>2000||args.p_body.trim().startsWith(prefix)))throw Error('Enter a valid message of up to 2000 characters.');
   return rpc(name==='ju9_send'?'ju21_send':'ju21_edit',args);
  }
  if(name==='ju11_send_media'){
   const bytes=from64(args.p_data);
   if(bytes.length<1||bytes.length>2097152||!validMediaSignature(args.p_mime,bytes))throw Error('Unsupported or invalid media file.');
   return rpc('ju21_send_media',args);
  }
  if(name==='ju11_sync'){
   const data=await rpc('ju21_sync',args);if(!data.access)return data;
   const nextMedia=new Map(),nextCache=new Map();
   const messages=await Promise.all((data.messages||[]).map(async m=>{
    if(m.deleted_at)return {...m,body:''};
    if(m.media_kind){
     const locked=m.encrypted===true&&!(await oldKey());
     const item={...m,legacyEncrypted:m.encrypted===true,legacyLocked:locked};nextMedia.set(String(m.id),item);return item;
    }
    if(typeof m.body!=='string'||!m.body.startsWith(prefix))return m;
    const cacheKey=JSON.stringify([m.id,m.sender_id,m.body]);
    try{const key=await oldKey();if(!key)throw Error('No old key');const body=cache.has(cacheKey)?cache.get(cacheKey):await decryptText(key,space,m.sender_id,m.body);nextCache.set(cacheKey,body);return {...m,body,legacyEncrypted:true}}
    catch{return {...m,body:'Older encrypted message · Original key unavailable',legacyEncrypted:true,decryptFailed:true}}
   }));
   media=nextMedia;cache=nextCache;return {...data,messages};
  }
  if(name==='ju11_get_media'){
   const m=media.get(String(args.p_id));if(!m||m.legacyLocked)throw Error('Attachment unavailable on this device.');
   const result=await rpc(name,args);
   if(Boolean(result.encrypted)!==Boolean(m.encrypted))throw Error('Attachment metadata mismatch.');
   let bytes;
   if(m.encrypted){try{const key=await oldKey();if(!key)throw Error();bytes=await decryptMedia(key,space,m.sender_id,m.media_kind,result.mime,result.data,true)}catch{throw Error('Original encryption key is unavailable or does not match this attachment.')}}
   else bytes=from64(result.data);
   if(!validMediaSignature(result.mime,bytes))throw Error('Invalid media file.');
   return {...result,data:to64(bytes)};
  }
  return rpc(name,args);
 };
}
