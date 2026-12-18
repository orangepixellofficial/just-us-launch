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
 const supportEmail=supportAddress(env.JUSTUS_SUPPORT_EMAIL);
 if(!hosted)return {hosted:false,origins:LOCAL_ORIGINS,host:'127.0.0.1',port:5173,origin:'http://127.0.0.1:5173',publicConfig:url&&isPublicKey(key)?{url,key,allowSignup:false,instagramUrl:instagram(env.JUSTUS_INSTAGRAM_URL),minPasswordLength:12}:null,supportEmail:null,minPasswordLength:12,credentialsValid};
 const origin=httpsOrigin(env.JUSTUS_PUBLIC_ORIGIN||env.RENDER_EXTERNAL_URL);
 if(!origin)throw Error('Hosted mode requires an exact HTTPS JUSTUS_PUBLIC_ORIGIN or RENDER_EXTERNAL_URL.');
 if(!credentialsValid)throw Error('Hosted mode requires a valid Supabase URL, publishable key, and server-only secret key.');
 if(env.JUSTUS_LOCAL_ENABLED!=='true')throw Error('Set JUSTUS_LOCAL_ENABLED=true to enable the existing Just Us backend.');
 const port=Number(env.PORT||10000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT.');
 const allowSignup=env.JUSTUS_ALLOW_SIGNUP==='true';
 if(allowSignup)throw Error('Public self-registration is disabled in Security Edition. Approve owners in the database.');
 return {hosted:true,origins:new Set([origin]),host:'0.0.0.0',port,origin,publicConfig:{url,key,allowSignup,instagramUrl:instagram(env.JUSTUS_INSTAGRAM_URL),minPasswordLength:12},supportEmail,minPasswordLength:12,credentialsValid};
}
export function originAllowed(request,origins,requirePostOrigin=false){
 const origin=request.headers.get('origin');
 if(origin&&!origins.has(origin))return false;
 if(requirePostOrigin&&request.method!=='GET'&&request.method!=='HEAD'&&!origin)return false;
 if(request.headers.get('sec-fetch-site')==='cross-site')return false;
 return true;
}
