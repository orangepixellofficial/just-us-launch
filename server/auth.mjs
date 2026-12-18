import {randomUUID} from 'node:crypto';
import {loginLimiter} from './limits.mjs';
import {LOCAL_ORIGINS,originAllowed} from './deployment.mjs';
import {temporaryPasswordOk,newPasswordOk,temporaryHint,passwordHint} from '../public/password-policy.js';

const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200)=>Response.json(body,{status,headers:noStore});
const generic='Invalid username or password.';
const nameOk=n=>typeof n==='string'&&/^[a-z0-9_]{3,24}$/.test(n);
const loginPasswordOk=p=>typeof p==='string'&&p.length>0&&Buffer.byteLength(p)<=256;
function config(env){
 const key=env.JUSTUS_SERVER_SECRET||env.SUPABASE_SERVICE_ROLE_KEY||'';
 if(env.JUSTUS_LOCAL_ENABLED!=='true'||!key||!env.SUPABASE_PUBLISHABLE_KEY)return null;
 try{const u=new URL(env.SUPABASE_URL);if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co')||u.pathname!=='/'||u.username||u.password||u.search||u.hash)return null;return{base:u.origin,key,pub:env.SUPABASE_PUBLISHABLE_KEY}}catch{return null}
}
async function read(request){
 if(!request.body)return null;
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{for(;;){const{done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return null}chunks.push(value)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return null}finally{reader.releaseLock()}
}
export function makeAuthHandler({env=process.env,fetcher=fetch,now=Date.now,uuid=randomUUID,origins=LOCAL_ORIGINS,hosted=false,minPasswordLength=6}={}){
 const allow=loginLimiter(now);
 let active=0;
 async function upstream(c,path,body,priv=false,method='POST'){
  const key=priv?c.key:c.pub,headers={apikey:key,'Content-Type':'application/json'};
  if(priv&&!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  const res=await fetcher(c.base+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
  let data;try{data=await res.json()}catch{data=null}return{res,data}
 }
 const rpc=(c,name,args)=>upstream(c,'/rest/v1/rpc/'+name,args,true);
 return async (request,source='local')=>{
  let admitted=false;
  try{
   if(request.method!=='POST')return reply({error:'Method not allowed'},405);
   if(!originAllowed(request,origins,hosted))return reply({error:'Request origin not allowed.'},403);
   if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return reply({error:'JSON required'},415);
   const c=config(env);if(!c)return reply({error:'Local login server is not configured. Add the private .env settings.'},503);
   const body=await read(request),username=typeof body?.username==='string'?body.username.trim().toLowerCase():'';
   if(!nameOk(username)||!loginPasswordOk(body?.password))return reply({error:generic},401);
   if(!allow(source,body.action==='activate'?'activate':'login',username))return reply({error:'Too many attempts. Wait five minutes.'},429);
   if(active>=12)return reply({error:'Authentication busy. Try again shortly.'},429);
   active++;admitted=true;
   if(body.action==='login'){
    const t=await rpc(c,'ju10_login_target',{p_username:username});
    if(!t.res.ok)return reply({error:'Login temporarily unavailable'},503);
    const email=typeof t.data==='string'&&t.data?t.data:null;
    const a=await upstream(c,'/auth/v1/token?grant_type=password',{email:email||'invalid-login@invalid.invalid',password:body.password});
    if(a.res.status===429)return reply({error:'Authentication is rate limited. Wait before signing in again.',code:'AUTH_RATE_LIMITED'},429);
    if(!a.res.ok||!email||!a.data?.access_token||!a.data?.refresh_token)return reply({error:generic},401);
    return reply({access_token:a.data.access_token,refresh_token:a.data.refresh_token});
   }
   if(body.action==='activate'){
    const temp=body.temp,display=typeof body.display==='string'?body.display.trim():'';
    if(!temporaryPasswordOk(temp))return reply({error:'Temporary password: '+temporaryHint},400);
    if(!newPasswordOk(body.password,minPasswordLength))return reply({error:'Permanent password: '+passwordHint.replace('at least 6','at least '+minPasswordLength)},400);
    if(body.password===temp)return reply({error:'Your permanent password must differ from the temporary password.'},400);
    if(display.length<2||display.length>40)return reply({error:'Enter a display name of 2–40 characters.'},400);
    if(body.adult!==true||body.terms!==true||body.privacy!==true)return reply({error:'Independent adult consent and acceptance are required.'},400);
    const check=await rpc(c,'ju10_check_partner',{p_username:username,p_temp:temp});
    if(!check.res.ok)return reply({error:'Partner setup temporarily unavailable'},503);
    if(check.data!==true)return reply({error:'Incorrect partner username or temporary password, or the password has expired, locked, or already been used. Ask the owner to replace it.'},401);
    // Opaque synthetic address is an internal GoTrue identifier, not an actual verified mailbox.
    // It is never used for mail, shown as a login credential, or returned to the browser.
    const email=uuid()+'@accounts.justus.invalid';
    const created=await upstream(c,'/auth/v1/admin/users',{email,password:body.password,email_confirm:true,app_metadata:{justus_internal_partner:true}},true);
    const uid=created.data?.id||created.data?.user?.id;
    if(created.data?.code==='weak_password'||created.data?.error_code==='weak_password')return reply({error:'The password does not meet your Supabase Auth security settings. Choose a stronger password.'},400);
    if(!created.res.ok||typeof uid!=='string')return reply({error:'Could not create partner account. Try again later.'},503);
    // Don't delete a user when outcome is uncertain. Orphan identity has no profile, grant, membership or alias.
    const result=await rpc(c,'ju10_activate_partner',{p_username:username,p_temp:temp,p_uid:uid,p_display:display,p_adult:true,p_terms:true,p_privacy:true});
    if(!result.res.ok){
     if(result.res.status>=400&&result.res.status<500){try{await upstream(c,'/auth/v1/admin/users/'+encodeURIComponent(uid),undefined,true,'DELETE')}catch{}}
     return reply({error:'Setup was not completed. Check with your partner or operator.'},409);
    }
    return reply({activated:true});
   }
   return reply({error:'Invalid action'},400)
  }catch{return reply({error:'Service temporarily unavailable. Try again later.'},503)}finally{if(admitted)active--}
 };
}
