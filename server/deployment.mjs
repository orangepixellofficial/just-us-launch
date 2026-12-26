// Deployment settings are trusted operator inputs, never request-derived.
export const LOCAL_ORIGINS=new Set(['http://127.0.0.1:5173','http://localhost:5173']);
const jwtRole=key=>{try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role}catch{return null}};
export const isPublicKey=key=>typeof key==='string'&&(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)&&jwtRole(key)==='anon'));
export const isSecretKey=key=>typeof key==='string'&&(/^sb_secret_[A-Za-z0-9_-]+$/.test(key)||(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)&&jwtRole(key)==='service_role'));
export function supabaseOrigin(value){try{const u=new URL(value);return u.protocol==='https:'&&/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname)&&!u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash?u.origin:null}catch{return null}}
function httpsOrigin(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname.includes('.')&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash?u.origin:null}catch{return null}}
const supportAddress=value=>typeof value==='string'&&/^[A-Za-z0-9._+%-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(value)?value:null;
function instagram(value){try{const u=new URL(value);return u.protocol==='https:'&&['instagram.com','www.instagram.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port?u.href:''}catch{return ''}}
export function loadDeployment(env=process.env,{hosted=false}={}){
 const url=supabaseOrigin(env.SUPABASE_URL),key=env.SUPABASE_PUBLISHABLE_KEY;
 const secret=env.JUSTUS_SERVER_SECRET||env.SUPABASE_SERVICE_ROLE_KEY;
 const credentialsValid=!!(url&&isPublicKey(key)&&isSecretKey(secret));
 const googleSignIn=credentialsValid&&env.JUSTUS_GOOGLE_SIGNIN==='true'&&(hosted||env.JUSTUS_GOOGLE_LOCAL==='true');
 const emailOtpEnabled=env.JUSTUS_EMAIL_OTP_ENABLED==='true'||(env.JUSTUS_EMAIL_OTP_ENABLED!=='false'&&!googleSignIn);
 const supportEmail=supportAddress(env.JUSTUS_SUPPORT_EMAIL);
 const grievanceEmail=supportAddress(env.JUSTUS_GRIEVANCE_EMAIL)||supportEmail;
 const safeText=v=>typeof v==='string'&&v.trim().length<=250?v.trim():'';
 const grievanceName=safeText(env.JUSTUS_GRIEVANCE_NAME);
 const businessName=safeText(env.JUSTUS_BUSINESS_NAME),businessAddress=safeText(env.JUSTUS_BUSINESS_ADDRESS);
 const upiId=/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/.test(env.JUSTUS_UPI_ID||'')?env.JUSTUS_UPI_ID:'';
 const paymentsEnabled=env.JUSTUS_UPI_ENABLED==='true'&&!!(upiId&&grievanceName&&grievanceEmail&&businessName&&businessAddress&&supportEmail);
 const minPasswordLength=env.JUSTUS_ALLOW_SIGNUP==='true'?12:4;
 const legalConfig={grievanceName,grievanceEmail,businessName,businessAddress,supportEmail,paymentsEnabled,upiId:paymentsEnabled?upiId:''};
 if(!hosted)return {hosted:false,origins:LOCAL_ORIGINS,host:'127.0.0.1',port:5173,origin:'http://127.0.0.1:5173',publicConfig:url&&isPublicKey(key)?{url,key,allowSignup:env.JUSTUS_ALLOW_SIGNUP==='true',googleSignIn,emailOtpEnabled,instagramUrl:instagram(env.JUSTUS_INSTAGRAM_URL),minPasswordLength,...legalConfig,upiId:''}:null,supportEmail,legalConfig,minPasswordLength,credentialsValid};
 const origin=httpsOrigin(env.JUSTUS_PUBLIC_ORIGIN||env.RENDER_EXTERNAL_URL);
 if(!origin)throw Error('Hosted mode requires an exact HTTPS JUSTUS_PUBLIC_ORIGIN or RENDER_EXTERNAL_URL.');
 if(!credentialsValid)throw Error('Hosted mode requires a valid Supabase URL, publishable key, and server-only secret key.');
 if(env.JUSTUS_LOCAL_ENABLED!=='true')throw Error('Set JUSTUS_LOCAL_ENABLED=true to enable the existing Just Us backend.');
 const port=Number(env.PORT||10000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT.');
 const allowSignup=env.JUSTUS_ALLOW_SIGNUP==='true';
 return {hosted:true,origins:new Set([origin]),host:'0.0.0.0',port,origin,publicConfig:{url,key,allowSignup,googleSignIn,emailOtpEnabled,instagramUrl:instagram(env.JUSTUS_INSTAGRAM_URL),minPasswordLength,...legalConfig,upiId:''},supportEmail,legalConfig,minPasswordLength,credentialsValid};
}
export function originAllowed(request,origins,requirePostOrigin=false){
 const origin=request.headers.get('origin');
 if(origin&&!origins.has(origin))return false;
 if(requirePostOrigin&&request.method!=='GET'&&request.method!=='HEAD'&&!origin)return false;
 if(request.headers.get('sec-fetch-site')==='cross-site')return false;
 return true;
}

// Shared hosted preflight: keep exactly the same release/credential gates
// on long-running Node and on serverless Cloudflare.
export function checkHostedRelease(env,settings){
 const c=settings.legalConfig;
 if((settings.publicConfig.allowSignup||c.paymentsEnabled)&&
    (env.JUSTUS_RELEASE_APPROVED!=='true'||!c.grievanceName||!c.grievanceEmail||!c.supportEmail||!c.businessName||!c.businessAddress))
  throw Error('Public signup or payments require reviewed release approval and complete public legal contact settings. Keep signup and payments disabled for staging.');
 if((env.JUSTUS_PASSWORD_PEPPER||'').length<32)throw Error('Configure the stable JUSTUS_PASSWORD_PEPPER environment secret before hosted startup.');
 // An invalid enabled UPI configuration must not activate the payment API.
 if(env.JUSTUS_UPI_ENABLED==='true'&&!c.paymentsEnabled)throw Error('Complete payment and legal settings before enabling UPI.');
}
export async function checkDatabaseReady(env,settings,fetcher=fetch){
 const key=env.JUSTUS_SERVER_SECRET||env.SUPABASE_SERVICE_ROLE_KEY;
 const headers={apikey:key,'Content-Type':'application/json'};
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
 const check=await fetcher(settings.publicConfig.url+'/rest/v1/rpc/ju23_release_ready',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(10000)});
 if(!check.ok||await check.json()!==true)throw Error('Install and verify database/34-purchase-invitations.sql on the reviewed schema before hosted startup.');
 if(settings.legalConfig.paymentsEnabled){
  const payment=await fetcher(settings.publicConfig.url+'/rest/v1/rpc/ju20_payments_ready',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(10000)});
  if(!payment.ok||await payment.json()!==true)throw Error('Payment collection is disabled in the database. Do not advertise or collect money until it is verified and enabled.');
 }
}
