const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const {createJustUsServer}=await import(pathToFileURL(process.cwd()+'/server/local.mjs'));
 const {server}=await createJustUsServer({env:{}});await new Promise(r=>server.listen(5173,'127.0.0.1',r));
 let browser;try{browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']})}catch(e){await new Promise(r=>server.close(r));throw e}
 const origin='http://127.0.0.1:5173',room='room',devices=new Map(),envs=[],messages=[{id:1,sender_id:'alice',body:'Existing legacy history',created_at:new Date().toISOString()}];
 let commitment=null,rawSeen=[],errors=[];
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
    case 'ju20_legal_status':data=true;break;
    case 'ju20_device_register': if(!devices.has(a.p_device))devices.set(a.p_device,{id:a.p_device,user_id:uid,public_key:a.p_public,first:![...devices.values()].some(d=>d.user_id===uid)});data=null;break;
    case 'ju18_room_crypto_status':data=commitment;break;
    case 'ju18_room_crypto_init':assert.equal(uid,'alice');data=commitment??=a.p_commitment;break;
    case 'ju20_device_list':data={devices:[...devices.values()].map(d=>({...d,sent:envs.some(e=>e.sender_id===a.p_device&&e.recipient_id===d.id)})),envelopes:envs.filter(e=>e.recipient_id===a.p_device)};break;
    case 'ju20_device_share':envs.push({sender_id:a.p_sender,recipient_id:a.p_recipient,public_key:devices.get(a.p_sender).public_key,wrapped_key:a.p_wrapped});data=null;break;
    case 'ju11_sync':data={access:true,premium:true,peer_online:true,peer_read:messages.length,messages,history:[]};break;
    case 'ju9_send': messages.push({id:messages.length+1,sender_id:uid,body:a.p_body,created_at:new Date().toISOString()});data=messages.length;break;
    case 'ju10_together_get':data={anniversary:null};break;
    default:throw Error('unexpected '+name);
   }
   return respond({data});
  });
  await p.goto(origin);return {p,c};
 }
 try{
  const a=await page('alice'); await a.p.locator('#ju-name').waitFor({timeout:10000});
  const b=await page('bob'); await b.p.locator('#ju-name').waitFor({timeout:20000});
  await a.p.locator('.ju-text').fill('Private mobile test');await a.p.locator('.ju-send').click();
  await b.p.getByText('Private mobile test',{exact:true}).waitFor({timeout:10000});
  assert.equal(rawSeen.some(([n,args])=>n==='ju9_send'&&args.p_body.includes('Private mobile test')),false);
  await b.p.reload();await b.p.locator('#ju-name').waitFor({timeout:15000});await b.p.getByText('Private mobile test',{exact:true}).waitFor();
  const n=await page('bob');await n.p.getByText('Waiting for secure connection',{exact:true}).waitFor({timeout:10000});
  assert.equal(await n.p.locator('#ju-name').count(),0);
  await a.p.getByRole('button',{name:'Security',exact:true}).click();a.p.on('dialog',d=>d.accept());
  await a.p.getByRole('button',{name:'Approve device',exact:true}).click();
  await n.p.getByRole('button',{name:'Check now',exact:true}).click();
  await n.p.locator('#ju-name').waitFor({timeout:15000});await n.p.getByText('Private mobile test',{exact:true}).waitFor();
  assert.equal(await n.p.getByText('Older messages in this history may not be end-to-end encrypted.').count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS: two mobile browser contexts auto-paired, ciphertext sent, history decrypted, reload retained IndexedDB key, third browser required approval, single legacy notice.');
 }finally{await browser.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1});
