// Short chat passwords are transformed only on the trusted server before Auth.
// Keep this pepper stable across deployments. Supabase still hashes the result.
import {createHmac} from 'node:crypto';
import {newPasswordOk} from '../public/password-policy.js';
export const ADMIN_MIN=12;
export const CHAT_MIN=4;
export const shortCredential=(password)=>typeof password==='string'&&Array.from(password).length<ADMIN_MIN;
export function authPassword(env,email,password){
 if(!shortCredential(password))return password;
 if(!newPasswordOk(password,CHAT_MIN))throw Error('Choose at least 4 characters.');
 const pepper=env.JUSTUS_PASSWORD_PEPPER||'';
 if(pepper.length<32)throw Error('Short-password support is not configured. Contact Orange Pixel.');
 return 'Ju16!'+createHmac('sha256',pepper).update(JSON.stringify([String(email).toLowerCase(),password])).digest('hex')+'A1!';
}
// Raw first preserves old passwords. Never retry rate limits or upstream failures.
export async function verifyPassword(env,email,password,send){
 let effective=password;
 let result=await send(effective);
 const response=result.r||result.res;
 if(!response.ok&&[400,401,422].includes(response.status)&&shortCredential(password)&&newPasswordOk(password,CHAT_MIN)&&(env.JUSTUS_PASSWORD_PEPPER||'').length>=32){
  effective=authPassword(env,email,password);
  result=await send(effective);
 }
 return {result,effective};
}
