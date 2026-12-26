import {loginLimiter,windowLimiter} from './limits.mjs';
import {LOCAL_ORIGINS,originAllowed} from './deployment.mjs';
import {verifyPassword} from './credentials.mjs';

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
export function makeAuthHandler({env=process.env,fetcher=fetch,now=Date.now,origins=LOCAL_ORIGINS,hosted=false,makeWindow=windowLimiter}={}){
 const allow=loginLimiter(now,makeWindow,"username");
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
   if(body.action!=='login')return reply({error:'Partner accounts are set up by the buyer. Sign in with your permanent password.'},400);
   if(!allow(source,'login',username))return reply({error:'Too many attempts. Wait five minutes.'},429);
   if(active>=12)return reply({error:'Authentication busy. Try again shortly.'},429);
   active++;admitted=true;
   if(body.action==='login'){
    const t=await rpc(c,'ju10_login_target',{p_username:username});
    if(!t.res.ok)return reply({error:'Login temporarily unavailable'},503);
    const email=typeof t.data==='string'&&t.data?t.data:null;
    const target=email||'invalid-login@invalid.invalid';
    const {result:a}=await verifyPassword(email?env:{},target,body.password,password=>upstream(c,'/auth/v1/token?grant_type=password',{email:target,password}));
    if(a.res.status===429)return reply({error:'Authentication is rate limited. Wait before signing in again.',code:'AUTH_RATE_LIMITED'},429);
    if(!a.res.ok||!email||!a.data?.access_token||!a.data?.refresh_token)return reply({error:generic},401);
    return reply({access_token:a.data.access_token,refresh_token:a.data.refresh_token});
   }
   return reply({error:'Invalid action'},400)
  }catch{return reply({error:'Service temporarily unavailable. Try again later.'},503)}finally{if(admitted)active--}
 };
}
