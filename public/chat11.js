// Full trial chat: all records are checked by room-scoped database RPCs.
const el=(tag,cls='',value='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=value;return n};
const button=(label,fn,cls='ju-soft')=>{const b=el('button',cls,label);b.type='button';b.onclick=fn;return b};
// Original, lightweight outline symbols; no external icon downloads.
const shapes=Object.freeze({
 appearance:'<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor"/>',
 activity:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2"/>',
 document:'<path d="M5 3h10l4 4v14H5ZM15 3v5h4M8 12h8m-8 4h8"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
 book:'<path d="M12 6c-3-2.4-6.2-2.6-9-1v14c3-1.6 6.1-1.3 9 1 2.9-2.3 6-2.6 9-1V5c-2.8-1.6-6-1.4-9 1Z"/><path d="M12 6v14M6 9h3m6 0h3m-12 4h3m6 0h3"/>',
 moon:'<path d="M20.5 14a8.7 8.7 0 0 1-10.4-10.5A9 9 0 1 0 20.5 14Z"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
 chat:'<path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.6-4.6A8.5 8.5 0 1 1 20.5 11.5Z"/><path d="M8 11.5h.1m3.9 0h.1m3.9 0h.1"/>',

 heart:'<path d="M12 20.4 4.1 12.7C-1 7.5 6.1 1.2 12 7c5.9-5.8 13 0.5 7.9 5.7Z"/>',
 phone:'<path d="M7 3.5 4.8 4a2 2 0 0 0-1.6 2.3c.9 7.4 7 13.5 14.5 14.5a2 2 0 0 0 2.3-1.6l.5-2.2-5-2.4-1.7 2a13 13 0 0 1-6.4-6.4l2-1.7Z"/>',
 video:'<rect x="3" y="5.5" width="13" height="13" rx="3"/><path d="m16 10 4.8-3v10L16 14"/>',
 photo:'<rect x="3.5" y="4" width="17" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 3.4 3.4 3.1-3 5 5"/>',
 send:'<path d="M21 3 3 10l7.6 3.4 3.4 7.6Z"/><path d="m10.6 13.4 5.6-5.6"/>',
 mic:'<rect x="9" y="2.8" width="6" height="12" rx="3"/><path d="M5.5 11v1a6.5 6.5 0 0 0 13 0v-1M12 18.5V22m-3 0h6"/>',
 micOff:'<path d="M9 9v3a3 3 0 0 0 5.2 2M9 5.7V5.8a3 3 0 0 1 6 0V11M5.5 11v1a6.5 6.5 0 0 0 10.8 4.9M18.5 11v1m-6.5 6.5V22m-3 0h6M3 3l18 18"/>',
 videoOff:'<path d="M3 3l18 18M3 7.5V15a3 3 0 0 0 3 3h9M10 6h3a3 3 0 0 1 3 3v1l5-3v10l-1.5-1"/>',
 bell:'<path d="M18.5 9a6.5 6.5 0 0 0-13 0v3l-2 4h17l-2-4V9ZM9.5 19a2.5 2.5 0 0 0 5 0"/>',
 habits:'<rect x="3.5" y="4.5" width="17" height="16" rx="3"/><path d="M7 2.5v4m10-4v4M4 9h16m-12 6 2.5 2.5 5-5"/>',
 history:'<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5M12 7v5l3 2"/>',
 shield:'<path d="M12 3 20 6v5.2c0 4.5-3.2 7.9-8 9.8-4.8-1.9-8-5.3-8-9.8V6Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
 plan:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 9h18M7 15h4m3 0h3"/>',
 logout:'<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m3-13 5 5-5 5m-5-5h13"/>',
 edit:'<path d="m4 16 12-12a2.1 2.1 0 0 1 3 3L7 19l-4 1Zm10-10 3 3M12 20h8"/>',
 trash:'<path d="M4 6h16M9 6V3h6v3m3.5 0-.8 13a2 2 0 0 1-2 2H8.3a2 2 0 0 1-2-2L5.5 6M10 10v7m4-7v7"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 refresh:'<path d="M20 7a8 8 0 1 0 .3 9M20 3v5h-5"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 checks:'<path d="m2 12 4 4 9-9m-4 6 3 3 8-9"/>',
 volume:'<path d="M4 9h4l5-4v14l-5-4H4Zm12 0a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12"/>',
 hangup:'<path d="M3 15c-1-3.5 2-6.5 9-6.5s10 3 9 6.5l-4 .5-1-2.8a11 11 0 0 0-8 0l-1 2.8Z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>'
});
export const iconMarkup=name=>{if(!Object.hasOwn(shapes,name))throw Error('Unknown icon');return '<svg class="ju-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+shapes[name]+'</svg>'};
function paintIcon(node,name,label,withText=false){node.innerHTML=iconMarkup(name);if(label){node.setAttribute('aria-label',label);node.title=label;if(withText)node.append(el('span','ju-icon-label',label))}return node}
function iconButton(name,label,fn,cls='ju-soft',withText=false){return paintIcon(button('',fn,cls),name,label,withText)}
export function formatCallElapsed(acceptedAt,now=Date.now()){
 const start=Date.parse(acceptedAt||'');
 if(!Number.isFinite(start)||!Number.isFinite(now)||start>now)return '';
 return formatDuration(now-start);
}
function formatDuration(milliseconds){
 const secs=Math.floor(Math.max(0,milliseconds)/1000),hours=Math.floor(secs/3600);
 const mins=Math.floor(secs/60)%60,seconds=secs%60;
 return (hours?String(hours)+':':'')+String(mins).padStart(2,'0')+':'+String(seconds).padStart(2,'0');
}
// Local connected duration uses a monotonic clock, not the machine's wall
// clock compared with a server timestamp. A reconnect keeps the same duration.
export function createCallClock({clock=()=>performance.now()}={}){
 let started=null;
 return {start(){if(started===null)started=clock()},read(){return started===null?'':formatDuration(clock()-started)},reset(){started=null}};
}
// ICE gathering can emit multiple candidates in the same event loop. Queue
// writes so normal calls do not exhaust the per-user concurrency guard.
export function createCallSignalQueue({send,wait=ms=>new Promise(r=>setTimeout(r,ms)),maxPending=64}){
 let generation=0,tail=Promise.resolve(),pending=0;
 function reset(){generation++;tail=Promise.resolve();pending=0}
 function enqueue(id,kind,payload){
  if(pending>=maxPending)return Promise.reject(Error('Too many pending call signals.'));
  const own=generation;pending++;
  const task=tail.then(async()=>{
   for(let attempt=0;;attempt++){
    if(own!==generation)return false;
    try{await send(id,kind,payload);return own===generation}
    catch(e){
     if(own!==generation)return false;
     // Retry only an explicit operation limit; never replay unknown outcomes.
     if(e?.code!=='OP_RATE_LIMITED'||attempt>=2)throw e;
     await wait(1000*(attempt+1));
    }
   }
  });
  tail=task.catch(()=>{});
  return task.finally(()=>{if(own===generation)pending--});
 }
 return {enqueue,reset};
}
const stamp=d=>new Date(d).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
export const dayKey=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
// Date-only UTC calculations keep the relationship count consistent for both people.
const ONE_DAY=86400000;
export const trackerToday=(now=new Date())=>now.toISOString().slice(0,10);
function parseTrackerDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return null;
 const d=new Date(value+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?d:null;
}
export function trackerDateError(value,today=trackerToday()){
 if(value==='')return '';
 if(!parseTrackerDate(value))return 'Choose a valid date with a four-digit year.';
 if(value>today)return 'Your Together date cannot be in the future.';
 return '';
}
function shiftedMonth(start,months){
 const d=new Date(start.getTime());d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);
 const end=new Date(d.getTime());end.setUTCMonth(end.getUTCMonth()+1,0);
 d.setUTCDate(Math.min(start.getUTCDate(),end.getUTCDate()));return d;
}
export function relationshipStats(value,today=trackerToday()){
 if(!value||trackerDateError(value,today))return null;
 const start=parseTrackerDate(value),now=parseTrackerDate(today);if(!start||!now)return null;
 let months=(now.getUTCFullYear()-start.getUTCFullYear())*12+now.getUTCMonth()-start.getUTCMonth();
 if(shiftedMonth(start,months)>now)months--;
 const years=Math.floor(months/12),anchor=shiftedMonth(start,months);
 let next=shiftedMonth(start,(now.getUTCFullYear()-start.getUTCFullYear())*12);
 if(next<now)next=shiftedMonth(start,(now.getUTCFullYear()-start.getUTCFullYear()+1)*12);
 return {years,months:months%12,days:(now-anchor)/ONE_DAY,totalDays:(now-start)/ONE_DAY,nextDate:next.toISOString().slice(0,10),untilAnniversary:(next-now)/ONE_DAY};
}
// One optional read per minute, only after a successful Premium chat sync.
export function createTogetherCounter({load,paint,clock=Date.now}){
 let active=false,stopped=false,date='',due=0,inFlight=null,epoch=0;
 function tick(){
  if(stopped)return;
  const stats=active&&relationshipStats(date,trackerToday(new Date(clock())));
  paint(stats?stats.totalDays:null);
 }
 function setActive(on){
  if(stopped||on===active)return;
  active=on;epoch++;date='';due=0;tick();
 }
 async function refresh(){
  if(stopped||!active||inFlight||clock()<due)return;
  const generation=epoch;const ticket={};inFlight=ticket;
  due=clock()+60000;
  try{
   const data=await load();
   if(!stopped&&active&&epoch===generation){date=data?.anniversary||'';tick()}
  }catch{
   // The optional tracker must never interrupt text chat, calls or presence.
   // Keep a previously verified date and retry after a longer cooldown.
   if(!stopped&&active&&epoch===generation)due=clock()+120000;
  }finally{if(inFlight===ticket)inFlight=null}
 }
 function dispose(){stopped=true;active=false;date='';epoch++}
 return {setActive,refresh,tick,dispose};
}
export const mimeAllowed=(mime)=>['image/jpeg','image/png','image/webp','audio/webm','audio/ogg','audio/mp4'].includes(mime);
// Transport explicitly uses the active user's access token, never the private key.
export function createSessionRpc({auth,base,key,getUserId,fetcher=fetch,clock=Date.now}){
 const url=new URL(base);
 if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co')||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Invalid Supabase URL.');
 if(typeof key!=='string'||key.startsWith('sb_secret_'))throw Error('A public Supabase key is required.');
 let refreshInFlight=null,lastRefreshByUser=null;
 function checked(session,expected){
  if(!session?.access_token||!expected||session.user?.id!==expected||getUserId()!==expected)throw Error('Your login session has ended or changed. Sign out and log in again.');
  return session;
 }
 async function getSession(expected){
  const {data,error}=await auth.getSession();
  if(error)throw Error('Login session unavailable. Sign out and log in again.');
  return checked(data?.session,expected);
 }
 async function request(name,args,session,expected){
  checked(session,expected);
  const res=await fetcher(url.origin+'/rest/v1/rpc/'+encodeURIComponent(name),{
   method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json','Accept':'application/json'},
   body:JSON.stringify(args),signal:AbortSignal.timeout(12000)
  });
  let data=null;try{data=await res.json()}catch{}
  if(!res.ok){const e=Error(typeof data?.message==='string'?data.message:'Request failed (HTTP '+res.status+').');e.code=data?.code;e.httpStatus=res.status;throw e;}
  return data;
 }
 async function recover(expected,previous){
  const latest=await getSession(expected);
  if(latest.access_token!==previous.access_token)return latest;
  if(refreshInFlight?.user===expected)return refreshInFlight.promise;
  if(lastRefreshByUser?.user===expected&&clock()-lastRefreshByUser.at<30000)throw Error('Sync authorization still failing. Sign out and log in again.');
  lastRefreshByUser={user:expected,at:clock()};
  const ticket={user:expected,promise:null};refreshInFlight=ticket;
  ticket.promise=(async()=>{const {data,error}=await auth.refreshSession();if(error)throw Error('Session refresh failed. Sign out and log in again.');return checked(data?.session,expected)})();
  try{return await ticket.promise}finally{if(refreshInFlight===ticket)refreshInFlight=null}
 }
 return async function sessionRpc(name,args={}){
  if(!/^[a-z0-9_]+$/.test(name))throw Error('Invalid RPC name.');
  const expected=getUserId(),session=await getSession(expected);
  try{return await request(name,args,session,expected)}
  catch(e){
   // Only synchronization is safe to retry here. Never silently replay sends or reactions.
   if(name!=='ju11_sync'||!(e.httpStatus===401||(e.code==='42501'&&/permission denied for function ju11_sync/i.test(e.message))))throw e;
   const refreshed=await recover(expected,session);
   return request(name,args,refreshed,expected);
  }
 };
}
const toBase64=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob)});
function photoBlob(file){
 return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),im=new Image();im.onload=()=>{try{const scale=Math.min(1,1280/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*scale));c.height=Math.max(1,Math.round(im.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);c.toBlob(b=>b?resolve(b):reject(Error('Unable to compress photo')),'image/jpeg',.77)}catch(e){reject(e)}finally{URL.revokeObjectURL(url)}};im.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Choose a supported image file.'))};im.src=url;});
}
export function mountChat11({root,rpc,space,userId,partner,plan,owner,onLogout,onPlan,onTogether,onSafety,onSecurity,onFeedback,onAccessLost,standardPrivate=false}){
 root.innerHTML='<aside class="ju-rail"><div class="ju-brand"><span class="ju-brandmark"></span><div>Just Us<small>Orange Pixel</small></div></div><div class="ju-railroom"><span class="ju-railchat"></span><div><strong>Private conversation</strong><small>Chat for two</small></div></div><nav class="ju-nav" aria-label="Chat tools"></nav><div class="ju-railfooter"><span class="ju-railplan"></span></div></aside><header class="ju-header"><div class="ju-identity"><span class="ju-avatar"></span><div><strong id="ju-name"></strong><div class="ju-header-meta"><small id="ju-presence">Connecting…</small><span class="ju-together-count" hidden><span aria-hidden="true">♡</span><span class="ju-together-days"></span></span></div></div></div><div class="ju-callbuttons"></div></header><div class="ju-notice" role="status" hidden></div><div class="ju-list" aria-label="Messages"></div><div class="ju-record" hidden></div><form class="ju-compose"><button type="button" class="ju-icon ju-photo" title="Send photo" aria-label="Send photo"></button><input type="file" accept="image/*" hidden><input class="ju-text" placeholder="Write a message…" maxlength="2000" autocomplete="off" aria-label="Message"><button type="button" title="Record voice note" class="ju-icon ju-voice" hidden aria-label="Record voice note"></button><button class="ju-send" aria-label="Send message"></button></form>';
 const $=s=>root.querySelector(s),list=$('.ju-list'),notice=$('.ju-notice'),input=$('.ju-text'),file=$('input[type=file]');
 $('#ju-name').textContent=partner;
 $('.ju-brandmark').innerHTML='<img src="just-us-logo.webp" alt="" width="44" height="32">';paintIcon($('.ju-railchat'),'chat');
 let dark=false;try{dark=localStorage.getItem('justus-chat-theme')==='dark'}catch{dark=document.documentElement.dataset.theme==='dark'}
 root.classList.toggle('ju-dark',dark);

 const partnerInitial=Array.from(String(partner||'').trim())[0]?.toUpperCase()||'♡';$('.ju-avatar').textContent=partnerInitial;paintIcon($('.ju-photo'),'photo','Send photo');paintIcon($('.ju-voice'),'mic','Record voice note');paintIcon($('.ju-compose .ju-send'),'send','Send message');
 let syncAfter=0,syncFailures=0,lastSync=performance.now(), disposed=false, syncing=false, premium=false, readId=0, lastIncoming=0, initial=true, revision='', history=[], current=null, currentDialog=null, rec=null, recStream=null, recTimer=null, cancelled=false, recordStart=0, sending=false, callBusy=false, callPending=false, callId=null, stream=null, remote=null, pc=null, cursor=0, pendingIce=[], overlay=null, callClockTimer=null, offerSent=false,signalErrorNotice='';
 const callClock=createCallClock();
 const signalQueue=createCallSignalQueue({send:(id,kind,payload)=>rpc('ju11_call_signal',{p_id:id,p_kind:kind,p_payload:payload})});
 const urls=new Map(),mediaLoads=new Set(),dialogs=new Set();
 const countBadge=$('.ju-together-count'),countText=$('.ju-together-days');
 const togetherCounter=createTogetherCounter({load:()=>rpc('ju10_together_get',{p_space:space}),paint:days=>{
  if(disposed)return;
  countBadge.hidden=days===null;
  if(days!==null){const label=days.toLocaleString('en-IN')+(days===1?' day':' days');if(countText.textContent!==label)countText.textContent=label;countBadge.title=label+' together';countBadge.setAttribute('aria-label',label+' together')}
 }});

 const showError=e=>{if(!disposed){notice.hidden=false;notice.textContent=e?.message||String(e)}};
 const clearError=()=>{notice.hidden=true;notice.textContent=''};
 const clearSyncError=()=>{if(notice.textContent.startsWith('Connection issue: '))clearError()};
 const run=async(fn,b)=>{if(disposed||b?.disabled)return;if(b)b.disabled=true;try{await fn()}catch(e){showError(e)}finally{if(b)b.disabled=false}};
 const attachDialog=(title)=>{const d=el('dialog','ju-dialog'+(dark?' ju-dark-dialog':''));const head=el('div','ju-dialoghead');head.append(el('h2','',title),iconButton('close','Close',()=>d.close(),'ju-soft ju-dialog-close'));d.append(head);document.body.append(d);dialogs.add(d);d.addEventListener('close',()=>{dialogs.delete(d);d.remove()});d.showModal();return d};
 function setPremium(on){premium=on;togetherCounter.setActive(on);for(const b of root.querySelectorAll('[data-premium]'))b.hidden=!on;$('.ju-voice').hidden=!on;if(!on&&rec){cancelled=true;if(rec.state!=='inactive')rec.stop()}}
 function addNav(symbol,label,fn,isPremium=false){const b=iconButton(symbol,label,fn,'ju-soft',true);if(isPremium){b.dataset.premium='1';b.hidden=true}$('.ju-nav').append(b)}
 addNav('habits','Habits',()=>run(openHabits),true);addNav('heart','Together',onTogether,true);addNav('history','Call history',openHistory);addNav('bell','Alerts',enableAlerts);if(owner)addNav('plan','Plan',onPlan);addNav('shield','Safety',onSafety);if(onSecurity)addNav('lock','Security',onSecurity);if(onFeedback)addNav('chat','Feedback',onFeedback);addNav('logout','Sign out',onLogout);
 for(const [mode,symbol] of [['audio','phone'],['video','video']]){const b=iconButton(symbol,mode==='audio'?'Audio call':'Video call',()=>run(()=>startCall(mode),b),'ju-callbtn');b.title=mode==='audio'?'Audio call':'Video call';b.setAttribute('aria-label',b.title);b.dataset.premium='1';b.hidden=true;$('.ju-callbuttons').append(b)}
 const theme=iconButton(dark?'sun':'moon',dark?'Light theme':'Dark theme',()=>{dark=!dark;root.classList.toggle('ju-dark',dark);document.documentElement.dataset.theme=dark?'dark':'light';document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#101010':'#FFFFFF');paintIcon(theme,dark?'sun':'moon',dark?'Light theme':'Dark theme');try{localStorage.setItem('justus-chat-theme',dark?'dark':'light')}catch{}},'ju-callbtn ju-theme');
 $('.ju-callbuttons').append(theme);
 // One control, two views. The original conversation and live call stay mounted.
 let notesOpen=false;
 const notesPanel=el('section','ju-notes-switchpanel');
 notesPanel.setAttribute('aria-label','Study notes');notesPanel.hidden=true;notesPanel.inert=true;
 const callIndicator=el('div','ju-notes-callstatus');callIndicator.setAttribute('role','status');callIndicator.hidden=true;
 const notesFrame=el('iframe','ju-notesframe');notesFrame.title='Class 12 study library';
 notesPanel.append(callIndicator,notesFrame);
 const notesToggle=iconButton('info','Open study notes',toggleNotes,'ju-notes-toggle');
 notesToggle.setAttribute('aria-pressed','false');
 root.append(notesPanel,notesToggle);
 const inertBefore=new Map();
 function lockChatNodes(){
  for(const node of root.children){
   if(node===notesPanel||node===notesToggle)continue;
   if(!inertBefore.has(node))inertBefore.set(node,node.inert);
   node.inert=true;
  }
 }
 function updateNotesCallStatus(){
  if(!notesOpen)return;
  const c=current;
  if(!c){callIndicator.hidden=true;callIndicator.textContent='';return}
  callIndicator.hidden=false;
  const audio=stream?.getAudioTracks().some(t=>t.enabled&&t.readyState==='live');
  const video=stream?.getVideoTracks().some(t=>t.enabled&&t.readyState==='live');
  const media=(audio?'Microphone on':'Microphone off')+' · '+(video?'Camera on':'Camera off');
  callIndicator.textContent=(c.status==='active'?'Call active':c.caller_id===userId?'Outgoing call':'Incoming call')+' · '+media+' · Tap i to return';
 }
 function toggleNotes(){
  if(!notesOpen&&rec){showError('Finish or cancel the voice recording before opening notes.');return}
  notesOpen=!notesOpen;
  root.classList.toggle('ju-notes-open',notesOpen);
  notesPanel.hidden=!notesOpen;notesPanel.inert=!notesOpen;
  notesToggle.setAttribute('aria-pressed',String(notesOpen));
  notesToggle.setAttribute('aria-label',notesOpen?'Return to conversation or call':'Open study notes');
  notesToggle.title=notesOpen?'Return to conversation or call':'Open study notes';
  if(notesOpen){
   if(!notesFrame.getAttribute('src'))notesFrame.src='/study.html';
   lockChatNodes();updateNotesCallStatus();
  }else{
   for(const [node,wasInert] of inertBefore){if(node.isConnected)node.inert=wasInert}
   inertBefore.clear();callIndicator.hidden=true;
  }
  notesToggle.focus({preventScroll:true});
 }
 function handleNotesEscape(e){if(notesOpen&&e.key==='Escape'){e.preventDefault();toggleNotes()}}
 root.addEventListener('keydown',handleNotesEscape);
 async function enableAlerts(){if(!('Notification' in window)){showError('Browser alerts are not available here.');return}try{const permission=await Notification.requestPermission();showError(permission==='granted'?'Alerts enabled while Just Us is open.':'Alerts are not permitted by this browser.')}catch(e){showError(e)}}
 function render(data){
  const messages=data.messages||[],keep=new Set(messages.filter(m=>m.media_kind&&!m.deleted_at&&(m.media_kind==='photo'||premium)).map(m=>String(m.id)));
  for(const [id,url] of urls)if(!keep.has(id)){URL.revokeObjectURL(url);urls.delete(id)}
  const sig=JSON.stringify([messages,data.peer_read,premium]);if(sig===revision)return;revision=sig;
  const near=list.scrollHeight-list.scrollTop-list.clientHeight<120,scroll=list.scrollTop;
  const existing=new Map(Array.from(list.children).filter(n=>n.dataset.mid).map(n=>[n.dataset.mid,n]));
  const nodes=[];if(standardPrivate){const privacy=el('div','ju-day','Private chat · New messages and media are not end-to-end encrypted.');privacy.dataset.mid='standard-notice';nodes.push(privacy)}if(!standardPrivate&&messages.some(m=>m.legacy&&!m.deleted_at)){const legacy=el('div','ju-day','Older messages in this history may not be end-to-end encrypted.');legacy.dataset.mid='legacy-notice';nodes.push(legacy)}let previousDay='';
  for(const m of messages){
   const mine=m.sender_id===userId,id=String(m.id),rev=JSON.stringify([m,mine&&Number(data.peer_read)>=Number(m.id),premium]);
   const day=new Date(m.created_at).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
   if(day!==previousDay){const separator=existing.get('day:'+day)||el('div','ju-day',day);separator.dataset.mid='day:'+day;nodes.push(separator);previousDay=day;}
   const old=existing.get(id);if(old?.dataset.rev===rev){nodes.push(old);continue}
   const wrap=el('article','ju-message '+(mine?'mine':'theirs'));wrap.dataset.mid=id;wrap.dataset.rev=rev;
   const bubble=el('div','ju-bubble');wrap.append(bubble);
   if(m.deleted_at)bubble.append(el('span','ju-deleted','Message deleted'));
   else if(m.media_kind){
    const container=el('div','ju-media');bubble.append(container);
    const showMedia=url=>{container.replaceChildren();const media=el(m.media_kind==='photo'?'img':'audio');media.src=url;if(m.media_kind==='photo'){media.alt='Shared photo';media.loading='lazy'}else{media.controls=true;media.preload='none'}container.append(media)};
    if(m.legacyLocked)container.textContent='Older encrypted attachment · Original key unavailable';
    else if(m.media_kind==='voice'&&!premium)container.textContent='Voice note · Premium';
    else if(urls.has(id))showMedia(urls.get(id));
    else {const load=button(m.media_kind==='photo'?'View photo':'Load voice note',()=>run(async()=>{if(mediaLoads.has(id))return;mediaLoads.add(id);try{const res=await rpc('ju11_get_media',{p_id:m.id});if(!res||!mimeAllowed(res.mime))throw Error('Unsupported media');if(disposed)return;const bytes=Uint8Array.from(atob(res.data.replace(/\s/g,'')),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:res.mime}));urls.set(id,url);showMedia(url)}finally{mediaLoads.delete(id)}},load),'ju-media-load');container.append(load)}
   }else bubble.append(el('span','ju-body',m.body));
   const meta=el('div','ju-meta',stamp(m.created_at)+(m.edited_at&&!m.deleted_at?' · Edited':''));if(mine){const read=Number(data.peer_read)>=Number(m.id),receipt=el('span','ju-receipt');paintIcon(receipt,read?'checks':'check',read?'Read':'Sent');receipt.append(el('span','',read?'Read':'Sent'));meta.append(receipt)}wrap.append(meta);
   if(!m.deleted_at){
    const actions=el('div','ju-messageactions');
    if(m.reactions?.length)actions.append(el('span','ju-reactions',m.reactions.map(x=>x.emoji).join(' ')));
    actions.append(iconButton('heart','React',()=>{const d=attachDialog('React');const tray=el('div','ju-emojis');for(const emoji of ['❤️','😂','😍','👍','🥺','🔥'])tray.append(button(emoji,()=>run(async()=>{await rpc('ju11_react',{p_id:m.id,p_emoji:emoji});d.close();await sync()})));tray.append(button('Remove mine',()=>run(async()=>{await rpc('ju11_react',{p_id:m.id,p_emoji:null});d.close();await sync()})));d.append(tray)},'ju-mini'));
    if(mine&&!m.media_kind&&!m.decryptFailed&&!m.legacyEncrypted)actions.append(iconButton('edit','Edit message',()=>run(async()=>{const text=prompt('Edit message',m.body);if(!text?.trim())return;await rpc('ju9_edit',{p_id:m.id,p_body:text.trim(),p_delete:false});await sync()}),'ju-mini'));
    if(mine)actions.append(iconButton('trash','Delete message',()=>run(async()=>{if(!confirm('Delete for both people?'))return;await rpc('ju9_edit',{p_id:m.id,p_body:'',p_delete:true});await sync()}),'ju-mini'));
    wrap.append(actions)
   }
   nodes.push(wrap)
  }
  if(!messages.length){const empty=el('div','ju-empty');empty.append(paintIcon(el('div','ju-emptyicon'),'heart'),el('h3','','A little hello goes a long way.'),el('p','','Send your first message.'));nodes.push(empty)}
  // Move only changed nodes to preserve playback in unchanged voice notes.
  for(let i=0;i<nodes.length;i++)if(list.children[i]!==nodes[i])list.insertBefore(nodes[i],list.children[i]||null);
  while(list.children.length>nodes.length)list.lastChild.remove();
  list.scrollTop=near?list.scrollHeight:scroll;
 }
 async function sync(){
  togetherCounter.tick();
  if(disposed||syncing||Date.now()<syncAfter)return;syncing=true;
  try{const data=await rpc('ju11_sync',{p_space:space,p_read_id:readId});if(disposed)return;if(!data.access){dispose();onAccessLost();return}
   lastSync=performance.now();syncFailures=0;syncAfter=0;clearSyncError();setPremium(data.premium===true);$('#ju-presence').textContent=data.peer_online?'Online now':'Offline';$('#ju-presence').classList.toggle('ju-online',!!data.peer_online);$('.ju-railplan').textContent=premium?(plan==='trial'?'Full Premium trial':'Premium plan'):'Basic plan';history=data.history||[];render(data);void togetherCounter.refresh();
   const incoming=(data.messages||[]).filter(m=>m.sender_id!==userId&&!m.deleted_at);const latest=Math.max(0,...incoming.map(m=>Number(m.id)));
   if(!initial&&latest>lastIncoming&&document.hidden&&'Notification' in window&&Notification.permission==='granted'){try{new Notification('Just Us',{body:'New message',tag:'just-us-message'})}catch{}}
   initial=false;lastIncoming=Math.max(lastIncoming,latest);if(!notesOpen&&!document.hidden&&document.hasFocus()&&list.scrollHeight-list.scrollTop-list.clientHeight<120)readId=Math.max(readId,latest);
   await updateCall(data.call||null);if(notesOpen){lockChatNodes();updateNotesCallStatus()}
  }catch(e){if(!disposed){syncFailures++;syncAfter=Date.now()+(e.code==='AUTH_RATE_LIMITED'?60000:Math.min(30000,2000*2**Math.min(syncFailures,4)));$('#ju-presence').textContent='Reconnecting…';$('#ju-presence').classList.remove('ju-online');showError('Connection issue: '+(e.message||e))}}finally{syncing=false}
 }
 async function sendMedia(kind,blob){if(!blob||blob.size<1||blob.size>2097152)throw Error('Media must be under 2 MB.');const mime=blob.type.split(';')[0];if(!mimeAllowed(mime))throw Error('Unsupported media format');await rpc('ju11_send_media',{p_space:space,p_kind:kind,p_mime:mime,p_data:await toBase64(blob)});await sync()}
 $('.ju-compose').onsubmit=e=>{e.preventDefault();if(sending||!input.value.trim())return;const value=input.value.trim();sending=true;run(async()=>{await rpc('ju9_send',{p_space:space,p_body:value});if(input.value.trim()===value)input.value='';clearError();await sync()},$('.ju-send')).finally(()=>sending=false)};
 $('.ju-photo').onclick=()=>file.click();file.onchange=()=>{const f=file.files?.[0];file.value='';if(f)run(async()=>{clearError();await sendMedia('photo',await photoBlob(f))},$('.ju-photo'))};
 $('.ju-voice').onclick=()=>run(startRecording,$('.ju-voice'));
 async function startRecording(){
  if(!premium||rec||current||callPending||stream)throw Error('Voice notes are unavailable during a call.');
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('Voice recording needs a supported browser and HTTPS or localhost.');
  cancelled=false;recStream=await navigator.mediaDevices.getUserMedia({audio:true});if(disposed||notesOpen){recStream.getTracks().forEach(t=>t.stop());recStream=null;return}
  try{const format=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(x=>MediaRecorder.isTypeSupported(x));if(!format)throw Error('No supported recording format.');rec=new MediaRecorder(recStream,{mimeType:format});const parts=[];rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};rec.onstop=()=>{const mime=rec.mimeType;recStream?.getTracks().forEach(t=>t.stop());recStream=null;rec=null;clearInterval(recTimer);$('.ju-record')?.setAttribute('hidden','');if(!cancelled&&!disposed)run(()=>sendMedia('voice',new Blob(parts,{type:mime})))};
   rec.start();recordStart=Date.now();const bar=$('.ju-record');bar.hidden=false;const timer=el('span','','Recording · 0s');bar.replaceChildren(timer,button('Cancel',()=>{cancelled=true;rec?.stop()}),button('Stop & send',()=>rec?.stop(),'ju-send'));recTimer=setInterval(()=>{const sec=Math.floor((Date.now()-recordStart)/1000);timer.textContent='Recording · '+sec+'s';if(sec>=60&&rec?.state==='recording')rec.stop()},500)
  }catch(e){recStream?.getTracks().forEach(t=>t.stop());recStream=null;rec=null;throw e}
 }
 async function openHabits(){
  const d=attachDialog('Our habits'),day=dayKey(),body=el('div','ju-habits');d.append(el('p','muted','Today · '+day+' · each account checks its own habits.'),body);
  const form=el('form','ju-habitform'),field=el('input');field.placeholder='Add a shared habit';field.maxLength=80;field.required=true;const add=el('button','ju-send','Add');form.append(field,add);d.append(form,iconButton('refresh','Refresh',()=>run(load),'ju-soft',true));
  async function load(){const rows=await rpc('ju11_habits_get',{p_space:space,p_day:day});if(!d.isConnected)return;body.replaceChildren();if(!rows.length)body.append(el('p','muted','No habits yet.'));for(const h of rows){const row=el('div','ju-habitrow');row.append(el('strong','',h.label),button(h.mine?'✓ You':'○ You',()=>run(async()=>{await rpc('ju11_habit_toggle',{p_id:h.id,p_day:day,p_done:!h.mine});await load()})),el('span','',h.theirs?'✓ Partner':'○ Partner'));if(h.creator_id===userId)row.append(button('Remove',()=>run(async()=>{if(!confirm('Remove this habit for both?'))return;await rpc('ju11_habit_delete',{p_id:h.id});await load()}),'ju-mini'));body.append(row)}}
  form.onsubmit=e=>{e.preventDefault();run(async()=>{await rpc('ju11_habit_add',{p_space:space,p_label:field.value});field.value='';await load()},add)};await load()
 }
 function openHistory(){const d=attachDialog('Call history');if(!history.length)d.append(el('p','muted','No calls yet.'));for(const c of history){const duration=c.accepted_at&&c.ended_at?Math.max(0,Math.round((new Date(c.ended_at)-new Date(c.accepted_at))/1000)):null;d.append(el('div','ju-history',(c.mode==='video'?'Video':'Audio')+' · '+(c.caller_id===userId?'Outgoing':'Incoming')+' · '+c.status+' · '+new Date(c.created_at).toLocaleString()+(duration===null?'':' · '+Math.floor(duration/60)+'m '+duration%60+'s')))}}
 async function acquire(mode){if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error('Calls need a supported browser on HTTPS or localhost.');const s=await navigator.mediaDevices.getUserMedia({audio:true,video:mode==='video'});if(disposed){s.getTracks().forEach(t=>t.stop());throw Error('Chat closed');}return s}
 async function startCall(mode){if(!premium||current||callPending||rec||stream)throw Error('Call unavailable.');callPending=true;try{stream=await acquire(mode);callId=await rpc('ju11_call_start',{p_space:space,p_mode:mode});if(disposed){try{await rpc('ju11_call_action',{p_id:callId,p_action:'end'})}catch{}stopCall();return}current={id:callId,caller_id:userId,mode,status:'ringing'};drawCall(current);await sync()}catch(e){stopCall();throw e}finally{callPending=false}}
 async function acceptCall(c){if(callBusy)return;if(rec)throw Error('Stop your voice recording before accepting.');callBusy=true;try{stream=await acquire(c.mode);callId=c.id;await rpc('ju11_call_action',{p_id:c.id,p_action:'accept'});if(disposed){try{await rpc('ju11_call_action',{p_id:c.id,p_action:'end'})}catch{}stopCall();return}current={...c,status:'active'};drawCall(current);await sync()}catch(e){stopCall();throw e}finally{callBusy=false}}
 async function endCall(c,action='end'){if(callBusy)return;callBusy=true;try{await rpc('ju11_call_action',{p_id:c.id,p_action:action});if(notice.textContent==='Please slow down and try again.')clearError()}finally{stopCall();current=null;callBusy=false;await sync()}}
 function clearSignalError(){if(signalErrorNotice&&notice.textContent===signalErrorNotice)clearError();signalErrorNotice=''}
 function stopCall(){clearSignalError();signalQueue.reset();callClock.reset();clearInterval(callClockTimer);callClockTimer=null;if(pc){pc.onicecandidate=null;pc.ontrack=null;pc.close()}pc=null;stream?.getTracks().forEach(t=>t.stop());stream=null;remote=null;callId=null;cursor=0;offerSent=false;pendingIce=[];overlay?.remove();overlay=null}
 function drawCall(c){
  const key=c.id+':'+c.status;if(overlay?.dataset.key===key)return;clearInterval(callClockTimer);callClockTimer=null;overlay?.remove();
  overlay=el('section','ju-calloverlay'+(c.mode==='video'?' ju-video-call':' ju-audio-call'));overlay.dataset.key=key;root.append(overlay);if(notesOpen){lockChatNodes();updateNotesCallStatus()}
  const callBrand=el('div','ju-call-brand');const callLogo=el('img');callLogo.src='just-us-logo.webp';callLogo.alt='';callBrand.append(callLogo,el('span','','Just Us'));
  const title=el('h2','',partner),desc=el('p','ju-callstatus',c.status==='ringing'?(c.caller_id===userId?'Calling…':'Incoming '+c.mode+' call'):'Connecting…');
  const avatar=el('div','ju-callheart',partnerInitial);avatar.setAttribute('aria-hidden','true');
  const clock=el('p','ju-call-clock');clock.setAttribute('aria-label','Elapsed time since call connected');clock.hidden=true;
  overlay.append(callBrand,avatar,title,desc,clock);
  if(c.status==='active'){
   const tick=()=>{if(pc?.connectionState==='connected')callClock.start();const elapsed=callClock.read();clock.hidden=pc?.connectionState!=='connected'||!elapsed;if(!clock.hidden)clock.textContent=elapsed;};
   tick();callClockTimer=setInterval(tick,1000);
  }
  let activeTools=null;
  if(c.status==='active'||c.caller_id===userId){
   const stage=el('div','ju-stage '+(c.mode==='audio'?'audio':'video'));const rv=el('video','ju-remote');rv.autoplay=true;rv.playsInline=true;rv.setAttribute('playsinline','');if(remote)rv.srcObject=remote;const lv=el('video','ju-local');lv.autoplay=true;lv.playsInline=true;lv.muted=true;lv.srcObject=stream;stage.append(rv,lv);overlay.append(stage);
   const tools=el('div','ju-calltools');activeTools=tools;tools.append(iconButton('mic','Microphone on',()=>{const t=stream?.getAudioTracks()[0];if(t){t.enabled=!t.enabled;paintIcon(tools.firstChild,t.enabled?'mic':'micOff',t.enabled?'Microphone on':'Microphone off',true)}},'ju-soft',true));if(c.mode==='video')tools.append(iconButton('video','Camera on',()=>{const t=stream?.getVideoTracks()[0];if(t){t.enabled=!t.enabled;paintIcon(tools.children[1],t.enabled?'video':'videoOff',t.enabled?'Camera on':'Camera off',true)}},'ju-soft',true));tools.append(iconButton('volume','Play sound',()=>run(()=>rv.play()),'ju-soft',true));overlay.append(tools);
  }
  const actions=activeTools||el('div','ju-calltools');if(c.status==='ringing'&&c.caller_id!==userId){actions.append(iconButton('phone','Accept',()=>run(()=>acceptCall(c)),'ju-accept',true),iconButton('hangup','Decline',()=>run(()=>endCall(c,'decline')),'ju-end',true))}else actions.append(iconButton('hangup','End call',()=>run(()=>endCall(c)),'ju-end',true));if(!activeTools)overlay.append(actions);
 }
 async function signal(kind,payload){return callId&&!disposed?signalQueue.enqueue(callId,kind,payload):false}
 async function updateCall(c){
  if(callBusy||callPending)return;if(!c){if(current||stream){stopCall();current=null}return}
  if(current&&current.id!==c.id)stopCall();
  current=c;drawCall(c);
  if(c.status!=='active')return;
  if(!stream||callId!==c.id){overlay.querySelector('.ju-callstatus').textContent='Call started in another tab or device. End it to reconnect.';return}
  if(!pc){
   const config=window.JUST_US_CONFIG||{},connection=new RTCPeerConnection({iceServers:config.iceServers||[{urls:'stun:stun.l.google.com:19302'}]});pc=connection;
   stream.getTracks().forEach(t=>connection.addTrack(t,stream));
   connection.onicecandidate=e=>{if(e.candidate&&pc===connection)signal('ice',e.candidate.toJSON()).catch(err=>{if(!disposed&&pc===connection&&!(connection.connectionState==='connected'&&err?.code==='OP_RATE_LIMITED')){signalErrorNotice=err?.message||String(err);showError(err)}})};
   connection.ontrack=e=>{if(pc!==connection)return;remote=e.streams[0]||remote||new MediaStream();if(!e.streams[0])remote.addTrack(e.track);const v=overlay?.querySelector('.ju-remote');if(v){v.srcObject=remote;v.play().catch(()=>{const status=overlay?.querySelector('.ju-callstatus');if(status)status.textContent='Tap Play sound to hear your partner.'})}};
   connection.onconnectionstatechange=()=>{if(pc!==connection)return;if(connection.connectionState==='connected'){callClock.start();clearSignalError()}const s=overlay?.querySelector('.ju-callstatus');if(s)s.textContent=({connected:'Connected',connecting:'Connecting…',disconnected:'Connection interrupted',failed:'Connection failed · try another network',closed:'Call ended'})[connection.connectionState]||'Connecting…'};
  }
  if(c.caller_id===userId&&!offerSent){const connection=pc;await connection.setLocalDescription(await connection.createOffer());if(pc!==connection||callId!==c.id)return;if(!await signal('offer',connection.localDescription.toJSON())||pc!==connection)return;offerSent=true}
  const events=await rpc('ju11_call_signals',{p_id:c.id,p_after:cursor});if(disposed||!pc||callId!==c.id)return;
  for(const event of events||[]){
   if(event.kind==='offer'&&c.caller_id!==userId){const connection=pc;await connection.setRemoteDescription(event.payload);await connection.setLocalDescription(await connection.createAnswer());if(pc!==connection||callId!==c.id||!await signal('answer',connection.localDescription.toJSON())||pc!==connection)return}
   else if(event.kind==='answer'&&c.caller_id===userId){if(!pc.remoteDescription)await pc.setRemoteDescription(event.payload)}
   else if(event.kind==='ice'){if(pc.remoteDescription)await pc.addIceCandidate(event.payload);else pendingIce.push(event.payload)}
   if(pc.remoteDescription&&pendingIce.length){for(const candidate of pendingIce)await pc.addIceCandidate(candidate);pendingIce=[]}
   cursor=event.id;
  }
 }
 function dispose(){if(disposed)return;disposed=true;togetherCounter.dispose();clearInterval(interval);clearInterval(recTimer);cancelled=true;if(rec&&rec.state!=='inactive')rec.stop();recStream?.getTracks().forEach(t=>t.stop());if(current)rpc('ju11_call_action',{p_id:current.id,p_action:'end'}).catch(()=>{});stopCall();for(const u of urls.values())URL.revokeObjectURL(u);urls.clear();for(const d of dialogs)d.remove();document.removeEventListener('visibilitychange',sync);root.removeEventListener('keydown',handleNotesEscape);notesPanel.remove();notesToggle.remove();for(const [node,wasInert] of inertBefore){if(node.isConnected)node.inert=wasInert}inertBefore.clear();root.classList.remove('ju-notes-open')}
 const interval=setInterval(()=>{if(stream&&performance.now()-lastSync>15000){stopCall();current=null;updateNotesCallStatus();showError('Call stopped because the server could not confirm access.')}sync()},2600);document.addEventListener('visibilitychange',sync);sync();return dispose;
}
