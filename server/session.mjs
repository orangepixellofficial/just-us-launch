// Local beta session bridge. Supabase still enforces every user RPC and entitlement.
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {loginLimiter,operationLimiter,windowLimiter} from './limits.mjs';
import {LOCAL_ORIGINS,originAllowed} from './deployment.mjs';
import {newPasswordOk} from '../public/password-policy.js';
import {authPassword,verifyPassword,ADMIN_MIN,CHAT_MIN} from './credentials.mjs';
import {makeAccountManager} from './accounts.mjs';
import {memoryAppearance,validAppearance} from './appearance.mjs';
const RPCS=new Set('ju24_checkout_allowed ju24_admin_record_refund ju21_legal_status ju21_accept ju21_room_ready ju21_send ju21_edit ju21_send_media ju21_sync ju20_payment_status ju20_legal_status ju20_accept ju20_device_register ju20_device_list ju20_device_share ju18_room_crypto_status ju18_room_crypto_init ju18_legal_status ju18_accept ju18_payment_list ju19_submit_payment ju18_admin_payments ju18_admin_payment_review ju13_submit_feedback ju13_admin_feedback ju13_admin_review_feedback ju13_admin_metrics ju12_admin_change ju12_admin_audit ju10_admin_list ju10_admin_mark_report ju10_admin_reports ju16_admin_set_removed ju10_choose_username ju10_owner_consent ju10_start_trial ju10_status ju10_together_get ju10_together_save ju9_close ju9_edit ju9_send ju11_call_action ju11_call_signal ju11_call_signals ju11_call_start ju11_get_media ju11_habit_add ju11_habit_delete ju11_habit_toggle ju11_habits_get ju11_react ju11_send_media ju11_sync'.split(' '));
const READ_RETRY=new Set(['ju24_checkout_allowed','ju21_legal_status','ju21_room_ready','ju21_sync','ju20_payment_status','ju20_legal_status','ju20_device_list','ju18_room_crypto_status','ju18_legal_status','ju18_payment_list','ju18_admin_payments','ju13_admin_feedback','ju13_admin_metrics','ju12_admin_audit','ju10_status','ju10_admin_list','ju10_admin_reports','ju10_together_get','ju11_sync','ju11_get_media','ju11_habits_get','ju11_call_signals']);
const TTL=8*3600*1000,MAX=150,PER_USER=3;
const adminOperation=n=>/^ju(?:10|12|13|16|18|24)_admin_/.test(n);
const res=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const fail=(message,status=400,code='')=>res({error:message,code},status);
const ended=()=>fail('Your session ended. Please sign in again.',401,'SESSION_ENDED');
async function body(request,limit=4096){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||'')||!request.body)throw Error('Invalid request');
 const reader=request.body.getReader(),chunks=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit){await reader.cancel();throw Error('Request too large')}chunks.push(value)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}finally{reader.releaseLock()}
}
function expiry(token){try{const p=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());return Number(p.exp)*1000||0}catch{return 0}}
export function makeSessionBridge({login,env=process.env,fetcher=fetch,clock=()=>performance.timeOrigin+performance.now(),origins=LOCAL_ORIGINS,hosted=false,minPasswordLength=CHAT_MIN,state=null,makeWindow=windowLimiter,appearance=memoryAppearance()}={}){
 const cookieName=hosted?"__Host-ju_session":"ju12_session";
 const cookie=(id,max=86400)=>cookieName+"="+id+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+max+(hosted?"; Secure":"");
 const sid=request=>{const pair=(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookieName+"="));if(pair.length!==1)return null;const id=pair[0].slice(cookieName.length+1);return /^[a-f0-9]{64}$/.test(id)?id:null};
 const allowAttempt=loginLimiter(clock,makeWindow,"session"),allowOperation=operationLimiter(clock,makeWindow);
 const otpTargetLimit=makeWindow({clock,namespace:"otp-target"});
 const publicSignup=env.JUSTUS_ALLOW_SIGNUP==='true';
 // Production retains exact HTTPS origin and Secure __Host- cookies.
 // Local OAuth is an explicit developer opt-in, loopback addresses only.
 const localGoogle=!hosted&&env.JUSTUS_GOOGLE_LOCAL==='true'&&origins.size>0&&[...origins].every(o=>LOCAL_ORIGINS.has(o));
 const googleEnabled=env.JUSTUS_GOOGLE_SIGNIN==='true'&&((hosted&&origins.size===1)||localGoogle);
 const emailOtpEnabled=env.JUSTUS_EMAIL_OTP_ENABLED==='true'||(env.JUSTUS_EMAIL_OTP_ENABLED!=='false'&&!googleEnabled);
 const googleAttempts=new Map(),googleCookie=hosted?'__Host-ju_google_attempt':'ju_local_google_attempt';
 const googleCookieValue=(id,max=600)=>googleCookie+'='+id+'; Path=/; HttpOnly;'+(hosted?' Secure;':'')+' SameSite=Lax; Max-Age='+max;
 const googleAttemptId=request=>{
  const pairs=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(googleCookie+'='));
  const id=pairs.length===1?pairs[0].slice(googleCookie.length+1):'';
  return /^[a-f0-9]{64}$/.test(id)?id:null;
 };
 const googleRedirect=(result,sessionCookie=null)=>new Response(null,{status:303,headers:{
  'Cache-Control':'no-store','Referrer-Policy':'no-referrer',Location:'/buyer?google='+result,
  'Set-Cookie':sessionCookie||googleCookieValue('',0)
 }});
 function pruneGoogle(){for(const [id,a] of googleAttempts)if(a.until<=clock())googleAttempts.delete(id)}
 function startGoogle(c,request,source){
  if(!googleEnabled||!secret)return fail('Google sign-in is not configured.',503);
  const callbackOrigin=new URL(request.url).origin;
  if(!origins.has(callbackOrigin)||request.headers.get('origin')!==callbackOrigin)return fail('Request origin not allowed.',403);
  if(sessions.has(sid(request)))return fail('Sign out before using Google sign-in.',409);
  if(!allowAttempt(source,'google-start','buyer'))return fail('Too many sign-in attempts. Wait five minutes.',429);
  pruneGoogle();
  const old=googleAttemptId(request);if(old)googleAttempts.delete(old);
  if(googleAttempts.size>=300)return fail('Sign-in busy. Try again shortly.',503);
  const id=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url');
  const authorize=new URL(c.base+'/auth/v1/authorize');
  authorize.searchParams.set('provider','google');
  authorize.searchParams.set('redirect_to',callbackOrigin+'/api/session/google-callback');
  authorize.searchParams.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'));
  authorize.searchParams.set('code_challenge_method','s256');
  authorize.searchParams.set('prompt','select_account');
  googleAttempts.set(id,{verifier,origin:callbackOrigin,until:clock()+600000});
  return res({url:authorize.toString()},200,{'Set-Cookie':googleCookieValue(id)});
 }
 // The provider's verified identity, not editable user metadata, establishes
 // Google's ownership of the mailbox. For non-Gmail / non-Workspace addresses
 // Google is not always authoritative; offer email OTP verification instead.
 function googleMailbox(u){
  const email=String(u?.email||'').trim().toLowerCase();
  if(!validEmail(email)||!u.email_confirmed_at||!Array.isArray(u.identities))return null;
  const domain=email.slice(email.lastIndexOf('@')+1);
  return u.identities.some(i=>{
   const d=i?.identity_data;
   return i?.provider==='google'&&String(d?.email||'').toLowerCase()===email&&d.email_verified===true&&
    (domain==='gmail.com'||String(d.hd||'').toLowerCase()===domain);
  })?email:null;
 }

 const validEmail=e=>typeof e==='string'&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
 const jwtClaims=t=>{try{return JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString())}catch{return {}}};
 const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
 const adminEnrollKey=env.JUSTUS_ADMIN_ENROLL_TOKEN||'';
 const secret=env.JUSTUS_SERVER_SECRET||env.SUPABASE_SERVICE_ROLE_KEY||'';
 const sessions=state?.sessions||new Map();
 const persist=(id,s,force=true)=>{if(sessions.get(id)===s)state?.save(id,s,force)};
 const touch=(id,s)=>{s.touched=clock();persist(id,s,false)};
 const manageAccount=makeAccountManager({env,fetcher,minPasswordLength});
 let authInFlight=0;
 let refreshBlockedUntil=state?.getCooldown()||0;
 function safeLog(...fields){console.warn('[Just Us]',...fields)}
 // Use verified upstream time, not the Windows clock, to schedule refresh.
 function setDeadline(s,token,response){
  const remote=Date.parse(response.headers.get('date')||'');
  const ttl=Math.max(0,expiry(token)-(Number.isFinite(remote)?remote:clock()));
  s.expires=clock()+ttl;
  s.margin=Math.min(30000,Math.floor(ttl/5));
 }
 function cooldown(r){
  const header=r.headers.get('retry-after');
  const seconds=Number(header);
  const remote=Date.parse(r.headers.get('date')||'');
  const until=Date.parse(header||'');
  const ms=header&&Number.isFinite(seconds)?seconds*1000:Number.isFinite(until)&&Number.isFinite(remote)?until-remote:60000;
  return Math.max(60000,ms);
 }
 function rateError(){const e=Error('Authentication is temporarily rate limited. Reconnecting automatically.');e.code='AUTH_RATE_LIMITED';throw e}
 function temporaryError(){const e=Error('Authentication service temporarily unavailable. Reconnecting automatically.');e.code='AUTH_TEMPORARY';throw e}

 function config(){try{const u=new URL(env.SUPABASE_URL);if(env.JUSTUS_LOCAL_ENABLED!=='true'||!env.SUPABASE_PUBLISHABLE_KEY||env.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_secret_')||u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co')||u.pathname!=='/'||u.username||u.password||u.search||u.hash)return null;return {base:u.origin,key:env.SUPABASE_PUBLISHABLE_KEY}}catch{return null}}
 function prune(){for(const [id,s] of sessions)if(clock()-s.touched>TTL||clock()-s.created>24*3600000)sessions.delete(id)}
 function safeUser(u){return {id:u.id,email:u.email||null}}
 async function upstream(c,path,method='GET',data,token){
  const headers={apikey:c.key,Accept:'application/json','Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  const r=await fetcher(c.base+path,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)}),signal:AbortSignal.timeout(12000)});
  let value=null;try{value=await r.json()}catch{}
  if(!r.ok)safeLog(method,path.split('?')[0],r.status,String(value?.code||'').replace(/[^A-Za-z0-9_]/g,'').slice(0,64));
  return{r,value};
 }
 async function registrationRpc(c,name,args){
  const headers={apikey:secret,'Content-Type':'application/json'};
  if(!secret.startsWith('sb_secret_'))headers.Authorization='Bearer '+secret;
  const r=await fetcher(c.base+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
  let value=null;try{value=await r.json()}catch{}
  if(!r.ok)safeLog('POST','/rest/v1/rpc/'+name,r.status,String(value?.code||'').replace(/[^A-Za-z0-9_]/g,'').slice(0,64));
  return {r,value};
 }
 async function adopt(c,request,tokens,method='password',expectedEmail=null){
  if(typeof tokens?.access_token!=='string'||typeof tokens?.refresh_token!=='string'||!expiry(tokens.access_token))return fail('Login session could not be established.',401);
  const check=await upstream(c,'/auth/v1/user','GET',undefined,tokens.access_token);
  if(check.r.status===429)return fail('Authentication is rate limited. Wait before signing in again.',429,'AUTH_RATE_LIMITED');
  if(!check.r.ok||!check.value?.id)return fail('Could not verify this login. Sign in again.',401);
  if(method==='otp'||method==='google'){
   // Do not trust a submitted ID or auth metadata from the client. Match the
   // verified identity to the requested email and recheck it in SQL.
   if(method==='google')expectedEmail=googleMailbox(check.value);
   if(!expectedEmail||String(check.value.email||'').toLowerCase()!==expectedEmail||!check.value.email_confirmed_at)
    return fail('Could not confirm this email. Please sign in again.',401);
   const registered=await registrationRpc(c,'ju17_register_verified_buyer',{p_uid:check.value.id,p_email:expectedEmail,p_allow_public:publicSignup});
   if(!registered.r.ok)return fail('Buyer setup temporarily unavailable. Please sign in and try again.',503);
   if(registered.value!==true)return fail(publicSignup?'Account setup unavailable. Contact support.':'New registration is paused. Try an existing account.',403,publicSignup?'ACCOUNT_RESTRICTED':'SIGNUP_PAUSED');
  }
  prune();
  const existing=sid(request);
  if(existing)sessions.delete(existing);
  const own=[...sessions].filter(([,s])=>s.user.id===check.value.id).sort((a,b)=>a[1].touched-b[1].touched);
  while(own.length>=PER_USER){const [old]=own.shift();sessions.delete(old)}
  if(sessions.size>=MAX)return fail('Session capacity reached. Try again later.',503);
  const id=randomBytes(32).toString('hex');
  const s={user:safeUser(check.value),access:tokens.access_token,refresh:tokens.refresh_token,touched:clock(),created:clock(),authMethod:method,flight:null,lastRefresh:0,retryAfter:0};
  setDeadline(s,tokens.access_token,check.r);sessions.set(id,s);
  return res({user:safeUser(check.value)},200,{'Set-Cookie':cookie(id)});
 }
 async function refresh(c,id,s,force=false,previous=null){
  if(s.flight)return s.flight;
  if(previous&&s.access!==previous)return true;
  if(!force&&s.expires>clock()+s.margin)return true;
  const canUseOld=()=>!force&&s.expires>clock()+1000;
  if(clock()<refreshBlockedUntil){if(canUseOld())return true;rateError()}
  if(clock()<s.retryAfter){if(canUseOld())return true;temporaryError()}
  if(force&&s.lastRefresh&&clock()-s.lastRefresh<60000)return false;
  // Mark the attempt before sending it; failures must not trigger a polling storm.
  s.lastRefresh=clock();
  persist(id,s);
  s.flight=(async()=>{
   let result;
   try{result=await upstream(c,'/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:s.refresh})}
   catch(e){s.retryAfter=clock()+30000;persist(id,s);safeLog('refresh network',e?.name,e?.cause?.code||'');if(canUseOld())return true;temporaryError()}
   const {r,value}=result;
   if(r.status===429){refreshBlockedUntil=Math.max(refreshBlockedUntil,clock()+cooldown(r));state?.setCooldown(refreshBlockedUntil);if(canUseOld())return true;rateError()}
   if(!r.ok){
    if(r.status===400||r.status===401||r.status===403){sessions.delete(id);return false}
    s.retryAfter=clock()+30000;persist(id,s);if(canUseOld())return true;temporaryError()
   }
   if(!value?.access_token||!value?.refresh_token||value.user?.id!==s.user.id||!expiry(value.access_token)){sessions.delete(id);return false}
   if(sessions.get(id)!==s)return false;
   s.access=value.access_token;s.refresh=value.refresh_token;setDeadline(s,s.access,r);s.retryAfter=0;persist(id,s);
   // A zero/invalid lifetime must not send a new token request on every poll.
   if(s.expires<=clock()+1000){s.retryAfter=clock()+60000;persist(id,s);temporaryError()}
   return true;
  })();
  try{return await s.flight}finally{s.flight=null}
 }
 return async function handle(request,source='local'){
  let release=null;
  const url=new URL(request.url),path=url.pathname;
  // The exact top-level OAuth callback is the only cross-site GET exception.
  // It never trusts browser-supplied tokens, email addresses or redirect URLs.
  if(path==='/api/session/google-callback'){
   if(request.method!=='GET'||!origins.has(url.origin))return fail('Request origin not allowed.',403);
   if(!googleEnabled||!secret)return googleRedirect('disabled');
   pruneGoogle();
   const id=googleAttemptId(request),attempt=id&&googleAttempts.get(id);
   if(!attempt||attempt.origin!==url.origin)return googleRedirect('retry');
   googleAttempts.delete(id);
   const code=url.searchParams.get('code');
   if(url.searchParams.has('error')||!code||code.length>512||!/^[-A-Za-z0-9._~]+$/.test(code))return googleRedirect('retry');
   if(!allowAttempt(source,'google-callback','buyer')||authInFlight>=12)return googleRedirect('busy');
   const c=config();if(!c)return googleRedirect('retry');
   authInFlight++;
   try{
    const exchanged=await upstream(c,'/auth/v1/token?grant_type=pkce','POST',{auth_code:code,code_verifier:attempt.verifier});
    if(exchanged.r.status===429)return googleRedirect('busy');
    if(!exchanged.r.ok)return googleRedirect('retry');
    const adopted=await adopt(c,request,exchanged.value,'google');
    if(!adopted.ok)return googleRedirect(adopted.status===403?(publicSignup?'denied':'paused'):adopted.status===429?'busy':adopted.status===401?'email':'retry');
    return googleRedirect('ok',adopted.headers.get('set-cookie'));
   }catch(e){safeLog('google callback',e?.name||'Error');return googleRedirect('retry')}finally{authInFlight--}
  }
  if(!originAllowed(request,origins,hosted))return fail('Request origin not allowed.',403);
  // The public read returns only a fixed theme name, never account data.
  if(path==='/api/theme'&&request.method==='GET'){try{return res({theme:appearance.get()})}catch{return fail('Appearance temporarily unavailable.',503)}}
  const c=config();if(!c)return fail('Local .env configuration is missing.',503);
  prune();
  try{
   if(path==='/api/chat-auth'){
    const raw=await login(request,source);
    if(!raw.ok)return raw;
    const data=await raw.json();
    return data?.access_token?await adopt(c,request,data):res(data);
   }
   if(path==='/api/session'&&request.method==='POST'){
    const data=await body(request,16000);
    if(authInFlight>=12)return fail('Authentication busy. Try again shortly.',429);
    authInFlight++;release=()=>{authInFlight--};
    if(data.action==='google-start')return startGoogle(c,request,source);
    if(data.action==='email-code'||data.action==='verify-code'){
     if(!emailOtpEnabled)return fail('Email OTP verification is disabled. Continue with Google.',403,'EMAIL_OTP_DISABLED');
     const email=String(data.email||'').trim().toLowerCase();
     if(!validEmail(email))return fail('Enter a valid email.',400);
     if(!allowAttempt(source,data.action,email))return fail('Too many attempts. Wait five minutes.',429);
     if(!secret)return fail('Email service unavailable.',503);
     // Enforce a second, cross-source target budget. Provider-side limits
     // still apply; no raw OTP or email is written to production logs.
     if(!otpTargetLimit(data.action+':'+email,data.action==='email-code'?3:8))
      return fail('Too many email code attempts. Wait five minutes.',429,'AUTH_RATE_LIMITED');
     const policy=await registrationRpc(c,'ju17_buyer_email_policy',{p_email:email});
     if(!policy.r.ok||!['approved','new','blocked'].includes(policy.value))
      return fail('Email service temporarily unavailable.',503);
     const permitted=policy.value==='approved'||(policy.value==='new'&&publicSignup);
     if(data.action==='email-code'){
      if(!permitted)return res({ok:true}); // No account-existence disclosure.
      const sent=await upstream(c,'/auth/v1/otp','POST',{email,create_user:policy.value==='new'});
      if(sent.r.status===429)return fail('Email delivery is rate limited. Wait a few minutes and try again.',429,'AUTH_RATE_LIMITED');
      if(!sent.r.ok)return fail('Could not send the email code. Try again later or contact Orange Pixel.',503,'EMAIL_SEND_FAILED');
      return res({ok:true});
     }
     if(!permitted)return fail('Email code invalid or expired.',401);
     if(typeof data.code!=='string'||!/^\d{6,8}$/.test(data.code))return fail('Enter the email code.',400);
     const result=await upstream(c,'/auth/v1/verify','POST',{email,token:data.code,type:'email'});
     if(result.r.status===429)return fail('Verification is rate limited. Wait and request a new code.',429,'AUTH_RATE_LIMITED');
     if(!result.r.ok)return fail('Email code invalid or expired. Request a new code and use the newest email.',401);
     return await adopt(c,request,result.value,'otp',email);
    }
    if(data.action==='email-login'){
     const email=String(data.email||'').trim(),password=String(data.password||'');
     if(!email||email.length>254||!password||Buffer.byteLength(password)>256)return fail('Invalid email or password.',401);
     if(!allowAttempt(source,'email-login',email.toLowerCase()))return fail('Too many sign-in attempts. Wait five minutes.',429);
     if(secret){
      const headers={apikey:secret,'Content-Type':'application/json'};
      if(!secret.startsWith('sb_secret_'))headers.Authorization='Bearer '+secret;
      const gate=await fetcher(c.base+'/rest/v1/rpc/ju16_email_login_allowed',{method:'POST',headers,body:JSON.stringify({p_email:email.toLowerCase()}),signal:AbortSignal.timeout(8000)});
      if(!gate.ok)return fail('Sign-in is temporarily unavailable.',503);
      if(await gate.json()!==true)return fail('Invalid email or password.',401);
     }
     const {result:loginResult}=await verifyPassword(env,email,password,password=>upstream(c,'/auth/v1/token?grant_type=password','POST',{email,password}));
     if(loginResult.r.status===429)return fail('Authentication is rate limited. Wait before signing in again.',429,'AUTH_RATE_LIMITED');
     if(!loginResult.r.ok)return fail('Invalid email or password.',401);
     return await adopt(c,request,loginResult.value);
    }
    return fail('Invalid session action.');
   }
   const id=sid(request),s=sessions.get(id);
   if(path==='/api/session'&&request.method==='GET'&&!s)return res({user:null});
   if(path==='/api/session/logout'&&request.method==='POST'){
    const data=await body(request);
    if(s&&data.userId!==s.user.id)return ended();
    sessions.delete(id);
    if(s){try{await upstream(c,'/auth/v1/logout?scope=local','POST',{},s.access)}catch{}}
    return res({ok:true},200,{'Set-Cookie':cookie('',0)});
   }
   if(!s)return ended();
   if(path==='/api/session'&&request.method==='GET'){
    if(!await refresh(c,id,s))return ended();touch(id,s);return res({user:s.user});
   }
   if(request.method!=='POST')return fail('Method not allowed',405);
   const data=await body(request,path==='/api/rpc'?3*1024*1024:4096);
   if(data.userId!==s.user.id)return ended();
   if(!await refresh(c,id,s))return ended();
   if(sessions.get(id)!==s)return ended();touch(id,s);
   if(path==='/api/theme'){
    if(!validAppearance(data.theme))return fail('Choose a supported theme.');
    if(jwtClaims(s.access).aal!=='aal2')return fail('Authenticator verification required.',403,'MFA_REQUIRED');
    release=allowOperation(s.user.id,'site-appearance',8);
    if(!release)return fail('Please slow down and try again.',429,'OP_RATE_LIMITED');
    // Reuse the authoritative status function: checks both current admin
    // identity and approval of a verified TOTP factor, not just client state.
    const check=await upstream(c,'/rest/v1/rpc/ju10_status','POST',{},s.access);
    if(!check.r.ok||check.value?.admin!==true||check.value.mfa_required!==false||check.value.mfa_approval_required!==false)
     return fail('Approved operator verification required.',403,'ACCESS_DENIED');
    if(sessions.get(id)!==s)return ended();
    return res({theme:appearance.set(data.theme)});
   }
   if(path==='/api/session/mfa'){
    const check=await upstream(c,'/rest/v1/rpc/ju15_admin_identity','POST',{},s.access);
    if(!check.r.ok||check.value!==true)return fail('Operator access required.',403);
    if(!allowAttempt(source,'mfa',s.user.id))return fail('Too many attempts. Wait five minutes.',429);
    const profile=await upstream(c,'/auth/v1/user','GET',undefined,s.access);
    if(!profile.r.ok)return fail('Could not inspect authenticator.',503);
    const factors=Array.isArray(profile.value?.factors)?profile.value.factors:[];
    const verified=factors.filter(f=>f.factor_type==='totp'&&f.status==='verified');
    if(data.action==='list')return res({factors:verified.map(f=>({id:f.id,name:f.friendly_name||'Authenticator'}))});
    if(data.action==='enroll'){
     if(verified.length||adminEnrollKey.length<32||!same(data.enrollToken,adminEnrollKey)||clock()-s.created>10*60000)return fail('Enrollment is restricted. Contact the operator.',403);
     if(s.enrollment)return fail('An enrollment is already pending. Verify it or contact the operator.',409);
     const result=await upstream(c,'/auth/v1/factors','POST',{factor_type:'totp',friendly_name:'Just Us operator'},s.access);
     if(!result.r.ok||!result.value?.id||!result.value?.totp?.secret)return fail('Authenticator enrollment unavailable.',503);
     s.enrollment=result.value.id;persist(id,s);
     return res({factorId:result.value.id,secret:result.value.totp.secret});
    }
    if(data.action!=='verify'||!/^\d{6}$/.test(data.code||'')||typeof data.factorId!=='string'||!(/^[a-f0-9-]{36}$/i.test(data.factorId))||!verified.some(f=>f.id===data.factorId)&&s.enrollment!==data.factorId)return fail('Select your authenticator and enter its six-digit code.',400);
    const challenge=await upstream(c,'/auth/v1/factors/'+data.factorId+'/challenge','POST',{},s.access);
    if(!challenge.r.ok||!challenge.value?.id)return fail('Authenticator challenge unavailable.',503);
    const result=await upstream(c,'/auth/v1/factors/'+data.factorId+'/verify','POST',{challenge_id:challenge.value.id,code:data.code},s.access);
    if(!result.r.ok||jwtClaims(result.value?.access_token||'').aal!=='aal2'||jwtClaims(result.value?.access_token||'').sub!==s.user.id)return fail('Invalid authenticator code.',401);
    return await adopt(c,request,result.value,'mfa');
   }
   if(path==='/api/accounts'){
    release=allowOperation(s.user.id,'account-setup',5);
    if(!release)return fail('Please slow down and try again.',429);
    const result=await manageAccount(c,s,data,(name,args)=>upstream(c,'/rest/v1/rpc/'+name,'POST',args,s.access));
    return result.ok?res({ok:true}):fail(result.error,result.status);
   }
   if(path==='/api/session/password'){
    if(clock()-s.created>10*60000)return fail('Sign in again before changing your password.',403);
    // Bootstrap only via recent verified email code, or require current password.
    let currentEffective;
    if(s.authMethod!=='otp'&&s.authMethod!=='google'){
     if(typeof data.currentPassword!=='string'||!data.currentPassword||Buffer.byteLength(data.currentPassword)>256||!allowAttempt(source,'password-change',s.user.id))return fail('Confirm your current password.',403);
     const {result:confirmed,effective}=await verifyPassword(env,s.user.email,data.currentPassword,password=>upstream(c,'/auth/v1/token?grant_type=password','POST',{email:s.user.email,password}));
     currentEffective=effective;
     if(!confirmed.r.ok||jwtClaims(confirmed.value?.access_token||'').sub!==s.user.id)return fail('Current password could not be verified.',403);
    }
    if(!newPasswordOk(data.password,minPasswordLength))return fail('Choose at least '+minPasswordLength+' characters and at most 72 UTF-8 bytes.');
    if(Array.from(data.password).length<ADMIN_MIN){
     const check=await upstream(c,'/rest/v1/rpc/ju15_admin_identity','POST',{},s.access);
     if(!check.r.ok||check.value!==false)return fail('Operator passwords require at least 12 characters.',403);
    }
    let password;try{password=authPassword(env,s.user.email,data.password)}catch(e){return fail(e.message,503)}
    const result=await upstream(c,'/auth/v1/user','PUT',{password,...(currentEffective?{current_password:currentEffective}:{})},s.access);
    if(!result.r.ok)return fail('Password update rejected. Check Auth security settings.',result.r.status);
    s.authMethod='password';persist(id,s);
    for(const [otherId,other] of sessions)if(otherId!==id&&other.user.id===s.user.id)sessions.delete(otherId);
    try{await upstream(c,'/auth/v1/logout?scope=others','POST',{},s.access)}catch{}
    return res({ok:true});
   }
   if(path!='/api/rpc'||!RPCS.has(data.name)||!data.args||typeof data.args!=='object'||Array.isArray(data.args))return fail('Unknown operation',404);
   if(['ju19_submit_payment','ju24_checkout_allowed'].includes(data.name)&&(env.JUSTUS_RELEASE_APPROVED!=='true'||env.JUSTUS_UPI_ENABLED!=='true'||!env.JUSTUS_UPI_ID||!env.JUSTUS_GRIEVANCE_NAME||!(env.JUSTUS_GRIEVANCE_EMAIL||env.JUSTUS_SUPPORT_EMAIL)||!env.JUSTUS_BUSINESS_NAME||!env.JUSTUS_BUSINESS_ADDRESS||!env.JUSTUS_SUPPORT_EMAIL))return fail('Payments are not enabled.',403);
   if(!['ju11_send_media','ju21_send_media'].includes(data.name)&&Buffer.byteLength(JSON.stringify(data.args))>65536)return fail('Operation input too large.',413);
   if(adminOperation(data.name)&&jwtClaims(s.access).aal!=='aal2')return fail('Authenticator verification required.',403,'MFA_REQUIRED');
   release=allowOperation(s.user.id,data.name,['ju11_sync','ju21_sync'].includes(data.name)?90:data.name==='ju11_call_signals'?120:data.name==='ju11_get_media'?20:60);
   if(!release)return fail('Please slow down and try again.',429,'OP_RATE_LIMITED');
   const token=s.access,send=()=>upstream(c,'/rest/v1/rpc/'+data.name,'POST',data.args,s.access);
   let result=await send();
   // A database privilege failure is not a token-expiry signal. Never refresh for 42501.
   const authFailure=r=>r.r.status===401&&r.value?.code!=='42501';
   if(authFailure(result)&&READ_RETRY.has(data.name)){
    if(await refresh(c,id,s,true,token)&&sessions.get(id)===s)result=await send();
    else if(!sessions.has(id))return ended();
   }
   if(result.r.ok&&data.name==='ju24_checkout_allowed'){
    if(result.value!==true||env.JUSTUS_UPI_ENABLED!=='true'||env.JUSTUS_RELEASE_APPROVED!=='true'||!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/.test(env.JUSTUS_UPI_ID||''))return fail('Checkout is not available for this account.',403,'ACCESS_DENIED');
    return res({data:{upiId:env.JUSTUS_UPI_ID}});
   }
   if(result.r.ok)return res({data:result.value});
   if(result.r.status===429)return fail('Service is rate limited. Wait before trying again.',429,'AUTH_RATE_LIMITED');
   if(result.r.status===401&&result.value?.code!=='42501')return fail('Authentication rejected. Sign in again if it continues.',401,'AUTH_REJECTED');
   // Only constant, known database error messages are surfaced; never relay arbitrary details.
   if(['ju9_send','ju9_edit','ju11_send_media'].includes(data.name)){
    if(result.value?.message==='Encrypted message required')return fail('The server requires encrypted messages. Reload the latest Just Us client.',409,'ENCRYPTION_REQUIRED');
    if(result.value?.message==='Room encryption setup required')return fail('Secure this device before sending. Open chat again or approve the device from a trusted browser.',409,'ROOM_KEY_REQUIRED');
   }
   if(data.name==='ju10_start_trial'&&result.value?.code==='P0001'){
    const known={'Complete owner account setup':'Complete your name, consent and login before starting the trial.','You are already a partner':'This account is already connected as a partner.','Trial already used; contact support for access':'Your free trial has already been used. View plans or contact support.','Closed paired spaces require operator review':'This paired space was closed. Contact support to review access.'};
    if(Object.hasOwn(known,result.value.message))return fail(known[result.value.message],409,'TRIAL_SETUP_REQUIRED');
   }
   if(data.name==='ju10_choose_username'&&result.value?.message==='Choose another username')return fail('That username is taken. Choose another.',409,'USERNAME_TAKEN');
   const message=result.value?.code==='PT429'?'Please slow down and try again.':result.value?.code==='42501'?'Access denied.':'Operation could not be completed. Check your input or access and try again.';
   return fail(message,result.value?.code==='PT429'?429:result.r.status,result.value?.code==='42501'?'ACCESS_DENIED':result.value?.code==='PT429'?'OP_RATE_LIMITED':'OPERATION_REJECTED');
  }catch(e){
   if(e?.code==='AUTH_RATE_LIMITED')return fail(e.message,429,e.code);
   if(e?.code==='AUTH_TEMPORARY')return fail(e.message,503,e.code);
   safeLog(path,e?.name||'Error',e?.cause?.code||e?.code||'no-code');
   return fail(e?.message==='Invalid request'||e?.message==='Request too large'?e.message:'Connection unavailable. Try again.',e?.message==='Invalid request'||e?.message==='Request too large'?400:503,'TEMPORARY_FAILURE')}finally{release?.()}
 };
}
