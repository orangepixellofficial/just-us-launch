const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const {createJustUsServer}=await import(pathToFileURL(process.cwd()+'/server/local.mjs'));
 const {server}=await createJustUsServer({env:{}});await new Promise(r=>server.listen(5173,'127.0.0.1',r));
 let browser;try{browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']})}catch(e){await new Promise(r=>server.close(r));throw e}
 const origin='http://127.0.0.1:5173',room='room',accepted=new Set(),messages=[{id:1,sender_id:'alice',body:'Existing legacy history',created_at:new Date().toISOString()},{id:2,sender_id:'alice',body:'ju18e1:U29tZUNpcGhlcnRleHQ=',created_at:new Date().toISOString()}];
 const rawSeen=[],errors=[];
 async function page(uid){
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/api/**',async route=>{
   const url=new URL(route.request().url()),b=route.request().postDataJSON()||{},name=b.name,a=b.args||{};
   const respond=data=>route.fulfill({json:data,status:200});
   if(url.pathname==='/api/session')return respond({user:{id:uid,email:uid+'@example.com'}});
   if(url.pathname==='/api/theme')return respond({theme:'classic'});
   if(url.pathname==='/api/session/logout')return respond({ok:true});
   assert.equal(url.pathname,'/api/rpc');
   rawSeen.push([name,a]);let data;
   switch(name){
    case 'ju10_status': data={eligible:true,owner:uid==='alice',username:uid,has_trial:true,space:room,active:true,partner:uid==='alice'?'Bob':'Alice',member_count:2,access:true,plan:'premium'};break;
    case 'ju21_legal_status':data=accepted.has(uid);break;
    case 'ju21_accept':assert.ok(a.p_adult&&a.p_terms&&a.p_privacy);accepted.add(uid);data=null;break;
    case 'ju21_room_ready':data=accepted.size===2;break;
    case 'ju21_sync':data={access:accepted.size===2,premium:true,peer_online:true,peer_read:messages.length,messages,history:[]};break;
    case 'ju21_send':assert.equal(accepted.size,2);messages.push({id:messages.length+1,sender_id:uid,body:a.p_body,created_at:new Date().toISOString()});data=messages.length;break;
    case 'ju10_together_get':data={anniversary:null};break;
    default:throw Error('unexpected '+name);
   }
   return respond({data});
  });
  await p.goto(origin);return {p,c};
 }
 async function agree(p){await p.locator('#adult').check();await p.locator('#termsAgree').check();await p.locator('#privacyAgree').check();await p.getByRole('button',{name:'Agree & continue'}).click()}
 try{
  const a=await page('alice');await agree(a.p);
  await a.p.getByText('Waiting for the other account',{exact:true}).waitFor();assert.equal(await a.p.locator('#ju-name').count(),0);
  const b=await page('bob');await agree(b.p);await b.p.locator('#ju-name').waitFor({timeout:10000});
  await a.p.getByRole('button',{name:'Check again'}).click().catch(()=>{});await a.p.locator('#ju-name').waitFor({timeout:15000});
  await a.p.locator('.ju-text').fill('Private mobile test');await a.p.locator('.ju-send').click();
  await b.p.getByText('Private mobile test',{exact:true}).waitFor({timeout:10000});
  assert.ok(rawSeen.some(([n,args])=>n==='ju21_send'&&args.p_body==='Private mobile test'));
  await b.p.reload();await b.p.locator('#ju-name').waitFor({timeout:15000});await b.p.getByText('Private mobile test',{exact:true}).waitFor();
  const n=await page('bob');await n.p.locator('#ju-name').waitFor({timeout:10000});
  await n.p.getByText('Existing legacy history',{exact:true}).waitFor();await n.p.getByText('Older encrypted message · Original key unavailable',{exact:true}).waitFor();
  await n.p.getByText('Private mobile test',{exact:true}).waitFor();
  assert.equal(await n.p.locator('#roomCode').count(),0);assert.equal(await n.p.getByRole('button',{name:'Security',exact:true}).count(),0);
  assert.equal(rawSeen.some(([name])=>name.startsWith('ju20_device_')||name.startsWith('ju18_room_crypto_')),false);
  assert.equal(messages[1].body,'ju18e1:U29tZUNpcGhlcnRleHQ=');
  assert.deepEqual(errors,[]);
  console.log('PASS: independent consent, two-phone standard chat, reload and new browser without recovery, old plaintext and locked ciphertext preserved.');
 }finally{await browser.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1});
