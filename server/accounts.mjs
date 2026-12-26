// New permanent accounts. The browser never receives the service key, internal
// account address, Auth tokens or password hash. Auth creation is followed by
// a single transactional attach, with cleanup only on a definite rejection.
import {randomUUID,randomBytes} from 'node:crypto';
import {newPasswordOk} from '../public/password-policy.js';
import {authPassword,CHAT_MIN} from './credentials.mjs';
const uuidOk=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validEmail=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&!x.endsWith('@accounts.justus.invalid');
const reasonOk=x=>typeof x==='string'&&x.trim().length>=3&&x.trim().length<=250;
const outcome=(error,status=400)=>({error,status});
export function makeAccountManager({env,fetcher=fetch,minPasswordLength=CHAT_MIN}){
 const secret=env.JUSTUS_SERVER_SECRET||env.SUPABASE_SERVICE_ROLE_KEY||'';
 return async function manage(c,s,data,rpc){
  if(!secret)return outcome('Account service unavailable.',503);
  const isAdmin=data.action==='add-buyer';
  if(isAdmin){
   const check=await rpc('ju16_admin_can_manage',{});
   if(!check.r.ok||check.value!==true)return outcome('Approved operator verification required.',403);
  }
  async function adminAuth(path,method,payload){
   const headers={apikey:secret,'Content-Type':'application/json'};
   if(!secret.startsWith('sb_secret_'))headers.Authorization='Bearer '+secret;
   const r=await fetcher(c.base+'/auth/v1/admin/users'+path,{method,headers,...(payload?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(12000)});
   let value=null;try{value=await r.json()}catch{}
   return {r,value};
  }
  async function attach(payload,name,args){
   const created=await adminAuth('','POST',payload);
   const uid=created.value?.id||created.value?.user?.id;
   if(!created.r.ok||!uuidOk(uid)){
    if(created.r.status===422||created.r.status===409)return outcome('Account details unavailable or already registered.',409);
    if(created.r.status===400)return outcome('Account creation rejected by Auth settings.',400);
    return outcome('Account creation unavailable. Try again later.',503);
   }
   const result=await rpc(name,{...args,p_uid:uid});
   if(result.r.ok)return {ok:true,status:200};
   // A definite SQL rejection rolls back the transaction. Never delete
   // a potentially attached user after a network or ambiguous server error.
   if(result.r.status>=400&&result.r.status<500&&result.r.status!==408&&result.r.status!==429){
    try{await adminAuth('/'+uid,'DELETE')}catch{}
   }
   return outcome('Account setup could not be confirmed. Refresh before retrying.',409);
  }
  if(data.action==='add-buyer'){
   const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
   if(!validEmail(email)||!['trial','basic','premium'].includes(data.plan)||!Number.isInteger(data.days)||data.days<1||data.days>365||!reasonOk(data.reason))return outcome('Enter a valid buyer email, plan, duration and reason.');
   return attach({email,email_confirm:false,password:'Ju16!'+randomBytes(32).toString('hex')+'A1!',app_metadata:{ju16_provisioned_by:s.user.id}},'ju16_admin_add_buyer',{p_plan:data.plan,p_days:data.days,p_reason:data.reason.trim()});
  }
  if(data.action==='create-partner'){
   const owner=data.ownerId||s.user.id,username=typeof data.username==='string'?data.username.trim().toLowerCase():'',display=typeof data.display==='string'?data.display.trim():'';
   if(!uuidOk(owner)||!/^[a-z0-9_]{3,24}$/.test(username)||display.length<2||display.length>40||!newPasswordOk(data.password,minPasswordLength)||data.password!==data.confirmPassword||data.authorized!==true)return outcome('Enter a valid username, display name, matching password ('+minPasswordLength+'+ characters) and confirm partner permission.');
   const check=await rpc('ju16_partner_available',{p_owner:owner,p_username:username});
   if(!check.r.ok||check.value!==true)return outcome('Partner setup unavailable or username already taken. Check access and try another username.',409);
   const email=randomUUID()+'@accounts.justus.invalid';
   let password;try{password=authPassword(env,email,data.password)}catch(e){return outcome(e.message,503)}
   return attach({email,password,email_confirm:true,app_metadata:{justus_internal_partner:true,ju16_owner_id:owner,ju16_provisioned_by:s.user.id}},'ju16_attach_partner',{p_owner:owner,p_username:username,p_display:display,p_authorized:true});
  }
  return outcome('Unknown account operation.',404);
 };
}
