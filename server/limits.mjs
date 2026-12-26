// Bounded, per-source/per-identity limits. No application-wide fixed login
// counter that can be intentionally exhausted by one caller.
// Trust only the last proxy-appended address, and only on a verified proxy
// deployment. Otherwise use the socket peer; never trust arbitrary headers.
import {isIP} from 'node:net';
export function clientSource(req,trustProxy=false){
 const remote=req.socket?.remoteAddress||'unknown';
 if(!trustProxy)return remote;
 const value=req.headers['x-forwarded-for'];
 const last=typeof value==='string'?value.split(',').at(-1).trim():'';
 return isIP(last)?last:remote;
}
export function windowLimiter({clock=Date.now,windowMs=300000,maxKeys=4096}={}){
 const map=new Map();let start=clock();
 return (key,limit)=>{
  if(clock()-start>=windowMs){map.clear();start=clock()}
  const n=map.get(key)||0;
  // If the map is full don't evict existing counters (which would permit
  // repeated attempts); unknown sources fail closed until window reset.
  if(!map.has(key)&&map.size>=maxKeys)return false;
  if(n>=limit)return false;
  map.set(key,n+1);return true;
 };
}
export function loginLimiter(clock=Date.now,makeWindow=windowLimiter,prefix="login"){
 const bySource=makeWindow({clock,namespace:prefix+"-source"}), byPair=makeWindow({clock,namespace:prefix+"-pair"});
 return (source,kind,identity)=>bySource(kind+':'+source,24)&&byPair(kind+':'+source+':'+identity,8);
}
export function operationLimiter(clock=Date.now,makeWindow=windowLimiter){
 const take=makeWindow({clock,windowMs:60000,maxKeys:6000,namespace:"operations"}),inflight=new Map();
 return (uid,kind,limit=100)=>{
  const n=inflight.get(uid)||0;if(n>=5||!take(uid+':'+kind,limit))return null;
  inflight.set(uid,n+1);
  let done=false;return ()=>{if(done)return;done=true;const left=(inflight.get(uid)||1)-1;if(left)inflight.set(uid,left);else inflight.delete(uid)};
 }
}
