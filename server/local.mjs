import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {makeAuthHandler} from './auth.mjs';
import {makeSessionBridge} from './session.mjs';
import {clientSource} from './limits.mjs';
import {loadDeployment} from './deployment.mjs';
const base=fileURLToPath(new URL('../public/',import.meta.url));
const allowed=new Map([['/','index.html'],['/admin','index.html'],['/buyer','index.html'],['/privacy','privacy.html'],...['index.html','app.js','password-policy.js','config.js','beta.css','chat11.js','chat11.css','aurora.css','just-us-logo.webp','orange-pixel.webp','icon.svg','study.html','reader.html','privacy.html'].map(x=>['/'+x,x])]);
// Only the included study resources are served; never expose the project directory.
for(const chapter of ['ray-optics','integrals']){
 allowed.set('/library/'+chapter+'.pdf','library/'+chapter+'.pdf');
 for(let i=1;i<=17;i++){const f='library/'+chapter+'-'+String(i).padStart(2,'0')+'.png';allowed.set('/'+f,f)}
}
const mime={pdf:'application/pdf',png:'image/png',webp:'image/webp',html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml'};
const apiPaths=new Set(['/api/chat-auth','/api/session','/api/session/logout','/api/session/password','/api/session/mfa','/api/session/google-callback','/api/accounts','/api/rpc']);
const inlineScriptHashes=async()=>{
 const hashes=new Set();
 for(const file of ['index.html','privacy.html','study.html','reader.html']){
  const html=await readFile(base+file,'utf8');
  for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g))hashes.add("'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");
 }
 return [...hashes].join(' ');
};
export async function createJustUsServer({env=process.env,hosted=false,fetcher=fetch}={}){
 const settings=loadDeployment(env,{hosted});
 if(hosted){
  const key=env.JUSTUS_SERVER_SECRET||env.SUPABASE_SERVICE_ROLE_KEY;
  const headers={apikey:key,'Content-Type':'application/json'};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  const check=await fetcher(settings.publicConfig.url+'/rest/v1/rpc/ju17_registration_ready',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(10000)});
  if(!check.ok||await check.json()!==true)throw Error('Install and verify database/22-public-buyer-registration.sql before hosted startup.');
  if((env.JUSTUS_PASSWORD_PEPPER||'').length<32)throw Error('Configure the stable JUSTUS_PASSWORD_PEPPER environment secret before hosted startup.');
 }
 const {origins,minPasswordLength}=settings;
 const login=makeSessionBridge({env,fetcher,origins,hosted,minPasswordLength,login:makeAuthHandler({env,fetcher,origins,hosted,minPasswordLength})});
 const hosts=new Set([...origins].map(o=>new URL(o).host));
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'SAMEORIGIN','Permissions-Policy':'camera=(self), microphone=(self), geolocation=()'};
 if(hosted){
  const hashes=await inlineScriptHashes();
  headers['Strict-Transport-Security']='max-age=31536000';
  headers['Content-Security-Policy']=[
   "default-src 'self'",
   "script-src 'self' "+hashes,
   "style-src 'self' 'unsafe-inline'",
   "img-src 'self' data: blob:",
   "media-src 'self' data: blob:",
   "connect-src 'self' "+settings.publicConfig.url,
   "frame-src 'self' blob:",
   "worker-src 'self' blob:",
   "object-src 'none'",
   "base-uri 'none'",
   "form-action 'self'",
   "frame-ancestors 'self'"
  ].join('; ');
 }
 const publicScript=settings.publicConfig?'window.JUST_US_CONFIG='+JSON.stringify(settings.publicConfig).replace(/</g,'\\u003c')+';':null;
 let apiActive=0;
 const server=http.createServer({headersTimeout:15000,requestTimeout:60000,maxHeaderSize:16384},async(req,res)=>{
  const send=(status,body,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(req.method==='HEAD'?undefined:body)};
  try{
   // Render's probes may use an internal Host. This returns no credentials or DB data.
   if(req.url==='/healthz'&&['GET','HEAD'].includes(req.method))return send(200,'ok',{'Content-Type':'text/plain; charset=utf-8'});
   if(!hosts.has(req.headers.host))return send(403,'Host not allowed');
   if(!req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\'))return send(400,'Invalid request target');
   const requestOrigin=hosted?settings.origin:'http://'+req.headers.host;
   const url=new URL(req.url,requestOrigin);
   if(url.origin!==requestOrigin)return send(400,'Invalid request target');
   if(apiPaths.has(url.pathname)){
    const method=req.method;
    if(!['GET','POST'].includes(method))return send(405,'Method not allowed');
    const cap=url.pathname==='/api/rpc'?3*1024*1024:url.pathname==='/api/session'?16000:url.pathname==='/api/chat-auth'?8192:4096;
    if(req.headers['content-length']!==undefined&&(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>cap))return send(413,JSON.stringify({error:'Request too large.'}),{'Content-Type':'application/json'});
    const request=new Request(url,{method,headers:req.headers,...(method==='POST'?{body:req,duplex:'half'}:{})});
    if(apiActive>=40)return send(503,JSON.stringify({error:'Service busy. Try again shortly.'}),{'Content-Type':'application/json','Retry-After':'3'});
    apiActive++;
    try{
     const response=await login(request,clientSource(req,hosted&&env.JUSTUS_TRUST_PROXY==='true'));
     res.writeHead(response.status,{...headers,...Object.fromEntries(response.headers)});
     res.end(Buffer.from(await response.arrayBuffer()));return;
    }finally{apiActive--}
   }
   if(url.pathname==='/admin/'&&['GET','HEAD'].includes(req.method))return send(302,'',{Location:'/admin'});
   const file=allowed.get(url.pathname);
   if(!file||!['GET','HEAD'].includes(req.method))return send(404,'Not found');
   let content;
   if(file==='config.js'&&publicScript)content=publicScript;
   else if(file==='privacy.html'&&hosted){
    content=await readFile(base+file,'utf8');
    content=content.replace('Supabase provides authentication and database services.','Supabase provides authentication and database services. Our web hosting provider processes requests and technical information needed to serve Just Us.');
    if(settings.supportEmail)content=content.replace('A dedicated public support email for privacy requests, including requests from people without active accounts, will be added before wider release beyond the public testing beta.','For privacy requests, including if you do not have an active account, contact <a href="mailto:'+settings.supportEmail+'">'+settings.supportEmail+'</a>.');
   }else content=req.method==='HEAD'?undefined:await readFile(base+file);
   return send(200,content,{'Content-Type':mime[file.split('.').pop()]});
  }catch{if(!res.headersSent)send(500,'Service temporarily unavailable');else res.destroy()}
 });
 server.maxRequestsPerSocket=1000;
 return {server,settings};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const hosted=process.argv.includes('--hosted');
  const {server,settings}=await createJustUsServer({hosted});
  server.listen(settings.port,settings.host,()=>console.log('Just Us 16.2 '+(hosted?'hosted beta':'local beta')+': '+settings.origin));
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),10000).unref()});
 }catch(e){console.error('Just Us configuration error:',e.message);process.exitCode=1}
}
