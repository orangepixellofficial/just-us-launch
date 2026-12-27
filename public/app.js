import {standardRoomRpc} from './standard-chat.js';
import {PAYMENT_PLANS,validReference,paymentLink} from './payments.js';
import {mountChat11,trackerToday,trackerDateError,relationshipStats,iconMarkup} from './chat11.js';
import {newPasswordOk,passwordHint} from './password-policy.js';
const $=id=>globalThis.document?.getElementById(id),app=$('app'),cfg=globalThis.window?.JUST_US_CONFIG||{};
const minimumPassword=cfg.minPasswordLength===12?12:4;
const permanentHint=minimumPassword===12?'Choose a unique password of at least 12 characters (up to 72 UTF-8 bytes).':passwordHint;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brand='<div class="brand"><img class="brand-logo" src="just-us-logo.webp" alt="" width="48" height="35"><div>Just <span>Us</span><small>ORANGE PIXEL</small></div></div>';
// Global operator-selected appearance, independent of personal light/dark.
let siteAppearance='classic',appearanceFetch=null,appearanceReadAt=0,appearanceEpoch=0;
const validAppearance=t=>t==='classic'||t==='christmas';
function applyAppearance(theme){
 if(!validAppearance(theme))return false;
 siteAppearance=theme;
 const doc=globalThis.document;if(!doc)return true;
 if(theme==='christmas')doc.documentElement.dataset.appearance='christmas';
 else delete doc.documentElement.dataset.appearance;
 applyTheme(readTheme());
 return true;
}
async function refreshAppearance(force=false){
 if(!force&&Date.now()-appearanceReadAt<60000)return siteAppearance;
 if(appearanceFetch)return appearanceFetch;
 const epoch=appearanceEpoch;
 appearanceFetch=(async()=>{const data=await localRequest('/api/theme');if(!validAppearance(data.theme))throw Error('Invalid appearance response.');if(epoch===appearanceEpoch){applyAppearance(data.theme);appearanceReadAt=Date.now()}return siteAppearance})();
 try{return await appearanceFetch}finally{appearanceFetch=null}
}
const themeButton='<button class="theme-button quiet" data-theme-button type="button" aria-label="Change theme"></button>';
function readTheme(){try{return localStorage.getItem("justus-chat-theme")==="dark"?"dark":"light"}catch{return globalThis.document?.documentElement?.dataset.theme==="dark"?"dark":"light"}}
function applyTheme(theme){const doc=globalThis.document;if(!doc)return;doc.documentElement.dataset.theme=theme;doc.querySelector('meta[name="theme-color"]')?.setAttribute("content",siteAppearance==="christmas"?(theme==="dark"?"#10251F":"#F8F4EA"):(theme==="dark"?"#101010":"#FFFFFF"));doc.querySelectorAll("[data-theme-button]").forEach(b=>{b.innerHTML=iconMarkup(theme==="dark"?"sun":"moon");b.setAttribute("aria-label",theme==="dark"?"Use light theme":"Use dark theme");b.title=b.getAttribute("aria-label")})}
function bindTheme(){applyTheme(readTheme());app?.querySelectorAll("[data-theme-button]").forEach(b=>b.onclick=()=>{const theme=readTheme()==="dark"?"light":"dark";try{localStorage.setItem("justus-chat-theme",theme)}catch{}applyTheme(theme)})}
if(app)applyTheme(readTheme());
const privacyLink='<a class="privacy-link" href="/privacy.html">Privacy Policy</a>';
const legal='<a class="link" href="/terms">Terms</a>'+privacyLink+'<a class="link" href="/acceptable-use">Acceptable use</a><a class="link" href="/refunds">Refunds</a><a class="link" href="/security">Security</a><a class="link" href="/grievance">Grievance &amp; support</a>';
const legalNotice='<aside class="beta-disclaimer" aria-label="Legal notice"><strong>For consenting adults · 18+ only</strong><p>Your chat is restricted to the two authorized accounts in the app. Use your own username and password, and keep them private. Users are responsible for their conduct and shared content. Unlawful activity is prohibited. New messages, photos and voice notes are not end-to-end encrypted. Authorized service operators may access them. Previously encrypted history stays encrypted. Avoid sharing sensitive information. <a href="/terms">Read the terms</a>.</p></aside>';
const authLegal=legal.replace('href="/privacy.html"','href="/privacy.html" target="_blank" rel="noopener noreferrer"');
const footer='<footer class="foot"><span class="foot-company"><span>Powered by</span><img src="orange-pixel.webp" alt="Orange Pixel" width="132" height="27"></span><span class="foot-legal">'+legal+'</span></footer>';
const roomKeys=new Map();
let user,state,poll=null,screenVersion=0,refreshing=false,loading=false,chatDispose=null;
const adminRoute=()=>globalThis.location?.pathname==='/admin';
const buyerRoute=()=>globalThis.location?.pathname==='/buyer';
const signedOutScreen=()=>adminRoute()?adminLogin():buyerRoute()?buyerSignup():landing();
const PLANS={trial:{name:'Premium trial'},basic:{name:'Basic'},premium:{name:'Premium'}};
const formatDate=d=>d?new Date(d).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'—';
const days=d=>Math.max(0,Math.ceil((new Date(d).getTime()-Date.now())/86400000));
function show(html,cls=''){if(chatDispose){chatDispose();chatDispose=null}clearInterval(poll);poll=null;screenVersion++;app.className=cls;app.innerHTML=html;app.querySelectorAll('[data-dialog]').forEach(b=>b.onclick=()=>$(b.dataset.dialog).showModal());bindTheme();}
globalThis.document?.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
function nav(){return '<nav class="nav">'+brand+'<div class="nav-actions"><button id="home" class="quiet">Home</button><button id="navLogin" class="secondary">Chat login</button>'+themeButton+'</div></nav>'}
function bindNav(){if($('home'))$('home').onclick=()=>buyerRoute()?location.assign('/'):user?dashboard():landing();if($('navLogin'))$('navLogin').onclick=()=>buyerRoute()?location.assign('/'):user?dashboard():chatLogin()}
function status(s){if($('statusMsg')){$('statusMsg').hidden=false;$('statusMsg').textContent=s}}
const statusBox='<p id="statusMsg" class="status" role="status"></p>';
function authShell(inner){show(nav()+'<div class="auth-wrap"><div class="auth-shell"><aside class="auth-art"><div class="art-shape"><img src="just-us-logo.webp" alt="" width="220" height="160"></div><div class="auth-art-copy"><h2>A space for two.</h2><p>Your moments. Together.</p></div></aside><section class="auth-panel">'+inner+statusBox+authLegal+'</section></div></div>'+footer);bindNav()}
function panel(inner,wide=false){show(nav()+'<div class="center-wrap"><section class="panel'+(wide?' wide':'')+'">'+inner+statusBox+(user?'<div class="divider"></div>'+(!adminRoute()&&state?.eligible?'<button class="quiet" id="panelFeedback">Send feedback</button>':'')+'<button class="quiet" id="logout">Sign out</button>':'')+'</section></div>'+footer);bindNav();if($('panelFeedback'))$('panelFeedback').onclick=feedbackDialog;if($('logout'))$('logout').onclick=logout}
function planCards(){
 return '<div class="plans"><article class="plan-card featured"><h3>Free trial</h3><div class="price">₹0 <small>/ 2 days</small></div><p>Full Premium experience for both of you.</p><ul><li>Two separate accounts</li><li>Photo and voice notes</li><li>Audio &amp; video calls</li><li>Reactions, habits and Together</li><li>No payment or card</li></ul><button id="trial">Start free trial</button></article><article class="plan-card"><h3>Basic</h3><div class="price">₹49 <small>/ 30 days</small></div><p>Stay connected.</p><ul><li>Text and photo sharing</li><li>Reactions, read receipts and online status</li><li>Edit, delete and safety controls</li></ul><button class="secondary" id="basicInfo">Choose plan</button></article><article class="plan-card"><h3>Premium</h3><div class="price">₹99 <small>/ 30 days</small></div><p>Make the space your own.</p><ul><li>Everything in Basic</li><li>Voice notes, audio and video calls</li><li>Habits, shared goal and anniversary</li></ul><button class="secondary" id="premiumInfo">Choose plan</button></article></div>'
}
function landing(){
 show('<nav class="nav aurora-nav">'+brand+'<div class="nav-actions"><button class="quiet" id="goPlans">Plans</button><button class="secondary" id="navLogin">Chat login</button>'+themeButton+'</div></nav><main class="wrap aurora-landing"><section class="hero"><div class="hero-copy"><div class="welcome-brand"><img src="just-us-logo.webp" alt="" width="150" height="107"><span>Just Us</span></div><h1>A space for two.</h1><div class="seasonal-greeting"><span aria-hidden="true">✦</span> Christmas edition · Celebrate together</div><p>Your moments. Together.</p><div class="actions"><button id="getStarted">Get started</button><button class="secondary" id="heroLogin">Log in</button></div><button class="quiet partner-entry" id="partnerStart">Partner sign in</button> <a class="link" href="/buyer">Buyer dashboard</a><p class="hint">2 days free · No card · No automatic billing</p>'+legalNotice+'<p class="landing-privacy"><button data-dialog="terms" class="link" type="button">Terms of Service</button> · '+privacyLink+'</p></div><div class="visual" aria-label="Illustration of the Just Us chat interface"><div class="phone"><div class="phone-head"><div class="avatar">A</div><div><b>Alex</b><br><small><span class="preview-dot"></span> Online now</small></div><div class="preview-call">'+iconMarkup('video')+'</div></div><div class="preview-icon-row" aria-hidden="true">'+['habits','heart','history','bell','plan','shield','chat','logout'].map(iconMarkup).join('')+'</div><div class="preview-date">Today</div><div class="bubble theirs">Hey! Are you free later? 😊</div><div class="bubble mine">Yes! What do you have in mind?<small>10:05 · ✓✓</small></div><div class="bubble theirs">Movie night? Just the two of us.</div><div class="bubble mine">Perfect! 💛</div><div class="phone-compose"><span>Message…</span><span class="preview-send">'+iconMarkup('send')+'</span></div></div></div></section><section class="feature-strip" aria-label="What you can do"><article><span class="feature-icon">'+iconMarkup('chat')+'</span><div><h3>Your private space</h3><p>Two individual logins. Messages are restricted to your paired accounts in the app.</p></div></article><article><span class="feature-icon">'+iconMarkup('video')+'</span><div><h3>Hear each other</h3><p>Voice notes and audio or video calls.</p></div></article><article><span class="feature-icon">'+iconMarkup('heart')+'</span><div><h3>Grow together</h3><p>Shared habits, goals and your day count.</p></div></article></section><section id="plans"><div class="section-head"><div><h2>Make it your space.</h2><p class="muted">Try the full experience free for two days. Paid plans activate after verified UPI payment.</p></div></div>'+planCards()+'</section><section class="about-orange" id="about-orange-pixel" aria-labelledby="about-orange-title"><div class="about-orange-logo"><img src="orange-pixel.webp" alt="Orange Pixel" width="440" height="89" loading="lazy"></div><div class="about-orange-copy"><h2 id="about-orange-title">About Orange Pixel</h2><p>Orange Pixel is a technology startup focused on AI-powered digital products, web development and automation. Just Us is a product of Orange Pixel.</p></div></section></main>'+footer);
 $('getStarted').onclick=()=>location.assign('/buyer');$('goPlans').onclick=()=>$('plans').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});$('navLogin').onclick=$('heroLogin').onclick=chatLogin;$('partnerStart').onclick=chatLogin;$('trial').onclick=()=>location.assign('/buyer');$('basicInfo').onclick=()=>upgradeInfo('basic');$('premiumInfo').onclick=()=>upgradeInfo('premium');
}
async function localRequest(path,body){
 let res;try{res=await fetch(path,{credentials:'same-origin',signal:AbortSignal.timeout(path==='/api/accounts'?60000:45000),...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})}catch{throw Error('Connection unavailable. Try again.')}
 let data;try{data=await res.json()}catch{throw Error('The service is temporarily unavailable. Try again.')}
 if(!res.ok){const e=Error(data.error||'Request failed.');e.code=data.code;throw e}
 return data;
}
async function rpc(name,args={}){
 if(!user?.id)throw Error('Please sign in again.');
 const id=user.id;
 try{const result=await localRequest('/api/rpc',{name,args,userId:id});if(user?.id!==id)throw Error('Account changed.');return result.data}
 catch(e){if(e.code==='SESSION_ENDED'&&user?.id===id){roomKeys.clear();user=null;state=null;(adminRoute()?adminLogin:chatLogin)();status('Your session ended. Please sign in again.')}throw e}
}
async function busy(button,fn){
 if(button?.disabled)return;
 const version=screenVersion,original=button?.textContent;
 if(button){button.disabled=true;button.textContent='Please wait…';button.setAttribute('aria-busy','true')}
 try{await fn()}catch(e){if(version===screenVersion)status(e?.message||'Something went wrong.')}
 finally{if(button){button.disabled=false;button.textContent=original;button.removeAttribute('aria-busy')}}
}
async function api(body){return localRequest('/api/chat-auth',body)}
function authForm(id,inner,submit){
 authShell('<form id="'+id+'">'+inner+'</form>');
 const form=$(id);form.onsubmit=e=>{e.preventDefault();busy(form.querySelector('button[type=submit]'),submit)};
 form.querySelectorAll('input[type=password]').forEach(input=>{
  const toggle=document.createElement('button');toggle.type='button';toggle.className='password-toggle link';toggle.textContent='Show password';toggle.setAttribute('aria-controls',input.id);
  toggle.onclick=()=>{const visible=input.type==='text';input.type=visible?'password':'text';toggle.textContent=visible?'Show password':'Hide password';toggle.setAttribute('aria-pressed',String(!visible))};input.after(toggle);
 });
}
function buyerSignup(){
 if(!cfg.googleSignIn){
  if(cfg.emailOtpEnabled===true)return emailSignup();
  authShell('<h1>Google sign-in unavailable</h1><p class="muted">Google buyer verification needs the Supabase configuration and Google provider enabled. Email OTP is disabled.</p>'+legalNotice+'<button type="button" class="secondary" id="accountSignIn">Already registered? Sign in</button>');
  $('accountSignIn').onclick=chatLogin;return;
 }
 authShell('<p class="step-label">'+(cfg.allowSignup?'BUYER REGISTRATION':'REGISTRATION PAUSED')+'</p><h1>Verify your account</h1><p class="muted">Use Google for quick verification, then set up both permanent chat logins. No separate Just Us email code is needed when using Google; Google may require its own security check.</p>'+legalNotice+'<div class="stack buyer-verification"><button type="button" class="primary google-sign-in" id="googleStart">Continue with Google</button>'+(cfg.emailOtpEnabled===true?'<button type="button" class="secondary" id="useEmailCode">Use email verification instead</button>':'')+'<button type="button" class="link" id="accountSignIn">Already registered? Sign in</button></div>');
 $('googleStart').onclick=()=>busy($('googleStart'),async()=>{
  const data=await localRequest('/api/session',{action:'google-start'});
  const next=new URL(data.url);
  if(next.origin!==cfg.url||next.pathname!=='/auth/v1/authorize'||next.searchParams.get('provider')!=='google')throw Error('Invalid Google sign-in response.');
  location.assign(next.href);
 });
 if($('useEmailCode'))$('useEmailCode').onclick=emailSignup;$('accountSignIn').onclick=chatLogin;
}
function emailSignup(){
 if(cfg.emailOtpEnabled!==true)return buyerSignup();
 authForm('emailForm','<p class="step-label">'+(cfg.allowSignup?'BUYER REGISTRATION':'REGISTRATION PAUSED')+'</p><h1>Verify your email</h1><p class="muted">'+(cfg.allowSignup?'Enter your email to create or recover your buyer account. Verify the code to set up permanent couple logins.':'New registrations are paused. Existing buyers may use email verification to recover their login.')+'</p>'+legalNotice+'<label for="email">Email address</label><input type="email" id="email" autocomplete="email" required><button class="primary" type="submit">Send verification code</button><button type="button" class="link" id="accountSignIn">Already registered? Sign in</button>',async()=>{
  const email=$('email').value.trim();await localRequest('/api/session',{action:'email-code',email});emailCode(email);
 });$('accountSignIn').onclick=chatLogin;
}
function emailCode(email){
 authForm('emailCodeForm','<h1>Check your email</h1><p class="muted">Check your inbox and spam folder for the newest verification code. Only use the most recent code.</p><label for="emailCode">Email verification code</label><input id="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" required><button class="primary" type="submit">Verify email</button><button class="link" type="button" id="resendCode">Send a new code</button><button class="link" type="button" id="emailStart">Use another email</button>',async()=>{
  const data=await localRequest('/api/session',{action:'verify-code',email,code:$('emailCode').value.trim()});user=data.user;const st=await rpc('ju10_status');if(st.username&&st.owner)ownerPasswordRecovery();else await dashboard();
 });$('emailStart').onclick=buyerSignup;
 $('resendCode').onclick=()=>busy($('resendCode'),async()=>{
  await localRequest('/api/session',{action:'email-code',email});$('emailCode').value='';status('If eligible, a new code has been requested. Check your newest email.');
 });
}
function ownerPasswordRecovery(){
 authForm('recoverOwner','<h1>Buyer verified</h1><p class="muted">Choose a new chat password, or continue to your space.</p><label for="newPw">New password</label><input id="newPw" type="password" autocomplete="new-password" required><label for="confirmNew">Confirm password</label><input id="confirmNew" type="password" autocomplete="new-password" required><button type="submit">Update password</button><button type="button" class="link" id="continueSpace">Continue without changing password</button>',async()=>{
 const pw=$('newPw').value;if(!newPasswordOk(pw,minimumPassword)||pw!==$('confirmNew').value)throw Error('Choose a unique password of at least ' + minimumPassword + ' characters and confirm it.');
 await localRequest('/api/session/password',{userId:user.id,password:pw});await dashboard();
 });$('continueSpace').onclick=dashboard;
}
function emailLogin(){
 authForm('emailLogin','<h1>Account sign in</h1><p class="muted">Use your verified email for initial setup or account recovery.</p><label for="email">Email</label><input id="email" type="email" autocomplete="email" required><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required><button type="submit" class="primary">Sign in</button><button class="link" type="button" id="emailStart">Verify with Google or email</button>',async()=>{
  const data=await localRequest('/api/session',{action:'email-login',email:$('email').value.trim(),password:$('password').value});user=data.user;await dashboard();
 });$('emailStart').onclick=buyerSignup
}
function chatLogin(){
 authForm('login','<h1>Welcome back.</h1><p class="muted">Log in to your private space.</p><label for="username">Username or email</label><input id="username" autocomplete="username" required placeholder="Your chat username"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required><button class="primary" type="submit">Log in</button><div class="actions"><button type="button" class="link" id="ownerRecovery">Buyer registration or recovery</button></div>',async()=>{
  const name=$('username').value.trim();if(name.includes('@')){const data=await localRequest('/api/session',{action:'email-login',email:name,password:$('password').value});user=data.user;await dashboard();return}if(!/^[A-Za-z0-9_]{3,24}$/.test(name))throw Error('Enter your own username (3–24 letters, numbers or underscores).');
  const data=await api({action:'login',username:name,password:$('password').value});
  if(!data.user?.id)throw Error('Restart the updated server.');user=data.user;await dashboard();
 });if($('ownerRecovery'))$('ownerRecovery').onclick=()=>location.assign('/buyer')
}
function adminLogin(){
 show('<div class="adm-login"><section class="adm-login-card"><div class="adm-brand-row">'+brand+themeButton+'</div><h1>Operator sign in</h1><form id="adminLoginForm"><label for="adminEmail">Email</label><input id="adminEmail" type="email" autocomplete="username" required><label for="adminPw">Password</label><input id="adminPw" type="password" autocomplete="current-password" required><button type="submit" class="primary">Sign in</button></form>'+statusBox+'<a href="/">Return to Just Us</a></section></div>');
 $('adminLoginForm').onsubmit=e=>{e.preventDefault();busy(e.target.querySelector('button'),async()=>{
  const data=await localRequest('/api/session',{action:'email-login',email:$('adminEmail').value.trim(),password:$('adminPw').value});
  user=data.user;await dashboard();
 })};
}
async function adminMfa(){
 panel('<h1>Operator verification</h1><p>Use your authenticator app. No SMS or payment is required.</p><div id="mfaArea"></div>');
 const area=$('mfaArea');
 const call=data=>localRequest('/api/session/mfa',{userId:user.id,...data});
 try{
  const result=await call({action:'list'});
  if(!area.isConnected)return;
  const verify=(factorId,secret=null)=>{
   area.innerHTML=(secret?'<p>In your authenticator app, add a time-based account with this setup key. Keep it private.</p><code id="mfaSecret"></code>':'')+'<form id="mfaVerify"><label for="mfaCode">Authenticator code</label><input id="mfaCode" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required><button type="submit">Verify</button></form>';
   if(secret)$('mfaSecret').textContent=secret;
   $('mfaVerify').onsubmit=e=>{e.preventDefault();busy(e.target.querySelector('button'),async()=>{const data=await call({action:'verify',factorId,code:$('mfaCode').value.trim()});user=data.user;await dashboard()})};
  };
  if(result.factors.length===1)verify(result.factors[0].id);
  else if(result.factors.length>1){
   area.innerHTML='<label for="factorChoice">Authenticator</label><select id="factorChoice"></select><button id="chooseFactor">Continue</button>';
   for(const factor of result.factors){const option=document.createElement('option');option.value=factor.id;option.textContent=factor.name;$('factorChoice').append(option)}
   $('chooseFactor').onclick=()=>verify($('factorChoice').value);
  }else{
   area.innerHTML='<p>First-time enrollment requires a private operator setup token from the server environment. Never share it.</p><form id="mfaEnroll"><label for="enrollToken">Operator setup token</label><input type="password" id="enrollToken" autocomplete="off" required><button type="submit">Set up authenticator</button></form>';
   $('mfaEnroll').onsubmit=e=>{e.preventDefault();busy(e.target.querySelector('button'),async()=>{const f=await call({action:'enroll',enrollToken:$('enrollToken').value});verify(f.factorId,f.secret)})}
  }
 }catch(e){status(e.message)}
}
const consentFields='<label class="check"><input type="checkbox" id="adult" required> I am at least 18 years old.</label><label class="check"><input type="checkbox" id="termsAgree" required> I accept the Terms of Service independently.</label><label class="check"><input type="checkbox" id="privacyAgree" required> I have read the Privacy Policy.</label><p class="consent-policy"><button data-dialog="terms" class="link" type="button">Read Terms of Service</button> · <a class="privacy-link" href="/privacy.html" target="_blank" rel="noopener noreferrer">Read Privacy Policy</a></p>';
function ownerConsent(){return completeOwnerSetup(true)}
// The database remains authoritative. Each successful stage is checked on
// resume, and passwords are never persisted to web storage.
function completeOwnerSetup(needsConsent){
 const startUid=user.id;
 let savedPassword=false;
 authForm('coupleSetup','<h1>Create your private space</h1><p class="muted">Create both permanent accounts. Your partner signs in independently with their own credentials.</p>'+
 '<section class="setup-section"><h2>Your account</h2>'+
 (needsConsent?'<label for="display">Your name</label><input id="display" minlength="2" maxlength="40" required autocomplete="name">':'')+
 '<label for="username">Your username</label><input id="username" pattern="[A-Za-z0-9_]{3,24}" autocomplete="username" required>'+
 '<label for="password">Your permanent password</label><input id="password" type="password" autocomplete="new-password" required minlength="'+minimumPassword+'">'+
 '<label for="confirmPw">Confirm your password</label><input id="confirmPw" type="password" autocomplete="new-password" required minlength="'+minimumPassword+'"><p class="hint">'+permanentHint+'</p>'+
 '<details><summary>Already set a password?</summary><label for="currentPw">Current password (only if previously set)</label><input id="currentPw" type="password" autocomplete="current-password"></details></section>'+
 '<section class="setup-section"><h2>Partner account</h2>'+partnerFields()+'</section>'+
 (needsConsent?legalNotice+consentFields:'')+
 '<button type="submit" class="primary">Create our space</button><button type="button" class="link" id="logout">Sign out</button>',async()=>{
  const version=screenVersion,check=()=>{if(user?.id!==startUid||version!==screenVersion)throw Error('Account setup was interrupted. Sign in to resume.')};
  const name=$('username').value.trim().toLowerCase(),password=$('password').value,currentPassword=$('currentPw').value;
  const details=partnerData();
  if(name===details.username.trim().toLowerCase())throw Error('Choose different usernames for both accounts.');
  if(!savedPassword&&(!newPasswordOk(password,minimumPassword)||password!==$('confirmPw').value))throw Error('Choose matching passwords of at least '+minimumPassword+' characters.');
  let latest=await rpc('ju10_status');check();
  if(latest.admin||latest.removed||latest.internal||latest.buyer_approved===false)throw Error('This account cannot create a space.');
  if(latest.username&&!savedPassword){await dashboard();return}
  if(needsConsent&&!latest.eligible){status('Saving your consent…');await rpc('ju10_owner_consent',{p_name:$('display').value,p_adult:$('adult').checked,p_terms:$('termsAgree').checked,p_privacy:$('privacyAgree').checked});check()}
  if(!await rpc('ju21_legal_status')){check();if(!needsConsent)throw Error('Please accept the current terms before proceeding.');await submitLegalAcceptance();check()}
  if(!savedPassword){status('Saving your login…');await localRequest('/api/session/password',{userId:startUid,password,currentPassword});check();savedPassword=true;
    for(const id of ['password','confirmPw','currentPw']){const input=$(id);input.value='';input.required=false;input.disabled=true;input.placeholder='Saved'}
  }
  if(!latest.username){const actual=await rpc('ju10_choose_username',{p_name:name});check();if(actual!==name)throw Error('Your account already has a permanent username. Sign in to continue.')}
  latest=await rpc('ju10_status');check();
  if(!latest.owner||latest.username!==name)throw Error('Your account status changed. Sign in to resume.');
  $('username').disabled=true;
  if(!latest.has_trial){status('Starting your access…');await rpc('ju10_start_trial');check();latest=await rpc('ju10_status');check()}
  if(!latest.active||!latest.space)throw Error('Your login is saved, but access could not start. Refresh or contact support.');
  if(latest.member_count===1&&!latest.partner){status('Creating your permanent partner account…');await localRequest('/api/accounts',{userId:startUid,...details});check()}
  // A retry after an ambiguous response reads the existing membership first.
  await dashboard();
  if($('statusMsg'))status('Accounts ready. Your username: '+name+' · Partner username: '+details.username.trim().toLowerCase()+'. Share only the partner’s credentials privately.');
 });$('logout').onclick=logout;
}
async function submitLegalAcceptance(){
 await rpc('ju21_accept',{p_adult:$('adult').checked,p_terms:$('termsAgree').checked,p_privacy:$('privacyAgree').checked});
}
function independentConsent(){
 authForm('newConsent','<h1>Legal notice</h1><p class="muted">Each account holder must personally accept the updated privacy terms. No recovery code is needed.</p>'+legalNotice+consentFields+'<button type="submit">Agree &amp; continue</button><button type="button" class="link" id="logout">Sign out</button>',async()=>{await submitLegalAcceptance();await dashboard()});
 $('logout').onclick=logout;
}
function chooseUsername(){
 let passwordSaved=false;
 authForm('usernameForm','<p class="step-label">STEP 3 · CHAT LOGIN</p><h1>Choose your login.</h1><p class="muted">You will use this username and password for chat. The username is permanent.</p><label for="currentPw">Current password (if you signed in with one)</label><input id="currentPw" type="password" autocomplete="current-password"><label for="username">Username</label><input id="username" pattern="[A-Za-z0-9_]{3,24}" required autocomplete="username"><label for="password">New password</label><input id="password" type="password" autocomplete="new-password" required><p class="hint">'+minimumPassword+' or more characters. Numbers-only, letters-only or mixed text are allowed. Use a long, unique password.</p><label for="confirmPw">Confirm password</label><input id="confirmPw" type="password" autocomplete="new-password" required><button type="submit" class="primary">Save my login</button><button type="button" class="link" id="logout">Sign out</button>',async()=>{
  if(!passwordSaved){const pw=$('password').value;if(!newPasswordOk(pw,minimumPassword))throw Error(permanentHint);if(pw!==$('confirmPw').value)throw Error('Passwords must match.');await localRequest('/api/session/password',{userId:user.id,password:pw,currentPassword:$('currentPw').value});passwordSaved=true;for(const id of ['password','confirmPw']){const el=$(id);el.value='';el.required=false;el.disabled=true;el.placeholder='Password saved';}}
  try{await rpc('ju10_choose_username',{p_name:$('username').value})}catch(e){throw Error('Password saved. '+e.message)}
  const next=await rpc('ju10_status');
  if(next.owner&&!next.has_trial){await rpc('ju10_start_trial')}
  await dashboard();
 });$('logout').onclick=logout
}
async function logout(){roomKeys.clear();try{await localRequest('/api/session/logout',{userId:user?.id||null})}catch(e){if(e.code!=='SESSION_ENDED'){if(chatDispose){chatDispose();chatDispose=null}user=null;state=null;(adminRoute()?adminLogin:chatLogin)();status('Local connection unavailable. Restart the server before signing in.');return}}user=null;state=null;signedOutScreen()}
async function dashboard(){
 if(!user){signedOutScreen();return}
 try{state=await rpc('ju10_status');
  if(adminRoute()){
   if(state.admin===true){if(state.mfa_required)return adminMfa();if(state.mfa_approval_required){panel('<h1>Authenticator approval pending</h1><p>Your second factor was verified. The Supabase project operator must approve this factor in SQL before the admin dashboard can open.</p><button id="retry">Check approval</button>');$('retry').onclick=dashboard;return}return adminDashboard()}
   panel('<h1>Access denied</h1><p>This account is not authorized for operator access.</p>');return;
  }
  if(state.admin===true){panel('<h1>Chat account unavailable</h1><p>This account is not a chat participant. Sign out to use another account.</p>');return}

  if(state.removed){panel('<h1>Account removed</h1><p>Access was disabled by Orange Pixel. Contact the operator for assistance.</p>');return}
  if(!state.eligible){if(state.internal||state.buyer_approved===false){panel('<h1>Account unavailable</h1><p>Sign out and verify your buyer email, or ask the operator for assistance.</p>');return}return ownerConsent()}
  if(!await rpc('ju21_legal_status'))return independentConsent();
  if(!state.username)return state.owner&&!state.internal?completeOwnerSetup(false):chooseUsername();
  if(!state.has_trial&&state.owner){const chosen=state.requested_plan||'trial';panel('<h1>Start your '+esc(PLANS[chosen]?.name||'trial')+'</h1><p>'+esc(state.requested_days||2)+' days of access for both accounts. No automatic renewal.</p><button id="startTrial">Start access</button>');$('startTrial').onclick=()=>busy($('startTrial'),async()=>{await rpc('ju10_start_trial');await dashboard()});return}
  if(!state.space){if(state.owner&&state.active){panel('<h1>Open your private space</h1><p>Your active trial or grant will not be extended.</p><button id="reopen">Create new space</button>');$('reopen').onclick=()=>busy($('reopen'),async()=>{await rpc('ju10_start_trial');await dashboard()});return}return expired()}
  if(!state.active)return expired();
  if(state.owner&&!state.partner&&state.member_count===1)return connect();
  if(buyerRoute()&&!state.owner){panel('<h1>Buyer dashboard</h1><p>Only the buyer can manage account setup. Your own chat login is ready.</p><a href="/">Open chat</a>');return}
  if(buyerRoute()&&state.owner&&state.member_count===2&&state.partner)return buyerAccounts();
  if(state.access&&state.partner){if(buyerRoute())return buyerAccounts();if(await rpc('ju21_room_ready',{p_space:state.space}))return chat();}
  panel('<h1>Waiting for the other account</h1><p>Both participants must sign in independently and accept the updated privacy terms before standard chat begins. If an account was removed, contact Orange Pixel.</p><button id="retry">Check again</button><button id="safety" class="quiet">Safety</button>');$('retry').onclick=dashboard;$('safety').onclick=safetyDialog;
  const waitingVersion=screenVersion,waitingUid=user.id;let checkingPartner=false;
  poll=setInterval(async()=>{if(checkingPartner||waitingVersion!==screenVersion||waitingUid!==user?.id||document.hidden)return;checkingPartner=true;try{const latest=await rpc('ju10_status');if(latest.access&&latest.partner&&(buyerRoute()||await rpc('ju21_room_ready',{p_space:latest.space}))&&waitingVersion===screenVersion&&waitingUid===user?.id)await dashboard()}catch{}finally{checkingPartner=false}},7000);
 }catch(e){if(e.code==='SESSION_ENDED')return;panel('<h1>Connection unavailable</h1><p class="muted">Try reconnecting. Your account and messages are unchanged.</p><button id="retry">Try again</button>');status(e.message);$('retry').onclick=dashboard}
}
function partnerFields(prefix='partner'){
 return '<label for="'+prefix+'User">Partner username</label><input id="'+prefix+'User" pattern="[A-Za-z0-9_]{3,24}" required autocomplete="off"><label for="'+prefix+'Display">Partner display name</label><input id="'+prefix+'Display" minlength="2" maxlength="40" required><label for="'+prefix+'Pw">Permanent password</label><input id="'+prefix+'Pw" type="password" minlength="'+minimumPassword+'" required autocomplete="new-password"><p class="hint">'+permanentHint+'</p><label for="'+prefix+'Confirm">Confirm password</label><input id="'+prefix+'Confirm" type="password" minlength="'+minimumPassword+'" required autocomplete="new-password"><label class="check"><input id="'+prefix+'Authorized" type="checkbox" required> Both participants are adults (18+) and account creation is authorized. Your partner must independently accept the current terms and privacy policy when signing in.</label>';
}
function partnerData(prefix='partner'){
 const password=$(prefix+'Pw').value,confirmPassword=$(prefix+'Confirm').value;
 if(!newPasswordOk(password,minimumPassword)||password!==confirmPassword)throw Error('Choose matching passwords of at least ' + minimumPassword + ' characters.');
 return {action:'create-partner',username:$(prefix+'User').value,display:$(prefix+'Display').value,password,confirmPassword,authorized:$(prefix+'Authorized').checked};
}
function connect(){
 panel('<p class="ready">✓ '+esc(PLANS[state.plan]?.name||'Active')+' · '+days(state.valid_until)+' days remaining</p><h1>Set up two accounts</h1><p>Create a permanent login for your partner. Both of you can sign in with your own username and password immediately.</p><div class="account-card"><h3>Your account</h3><strong>'+esc(state.username)+'</strong><p class="hint">Your permanent login is ready. Your verified buyer email is used for recovery.</p></div><div class="account-card"><h3>Partner account</h3><form id="partnerForm">'+partnerFields()+'<button type="submit" class="primary">Create permanent partner account</button></form></div><div class="stack"><button id="plan" class="quiet">View plan</button><button id="safety" class="quiet">Safety</button></div>');
 $('partnerForm').onsubmit=e=>{e.preventDefault();busy(e.target.querySelector('button'),async()=>{
  const details=partnerData();await localRequest('/api/accounts',{userId:user.id,...details});
  await dashboard();
  if($('statusMsg'))status('Both permanent logins are ready. Share only your partner’s own credentials privately.');
 })};
 $('safety').onclick=safetyDialog;$('plan').onclick=planScreen;
}
function buyerAccounts(){
 panel('<p class="ready">✓ '+esc(PLANS[state.plan]?.name||'Active')+' · '+days(state.valid_until)+' days remaining</p><h1>Your couple accounts</h1><div class="account-card"><h3>Your account</h3><strong>'+esc(state.username)+'</strong><p class="hint">Permanent login ready</p></div><div class="account-card"><h3>Partner account</h3><strong>'+esc(state.partner)+'</strong><p class="hint">Permanent login ready. Your partner signs in with the username and password you created, then independently accepts the terms.</p></div><div class="stack"><a href="/" class="buyer-open-chat">Open chat</a><button id="plan" class="secondary">View plan</button><button id="safety" class="quiet">Safety</button></div>');
 $('plan').onclick=planScreen;$('safety').onclick=safetyDialog;
}
function instagram(){const raw=cfg.instagramUrl||'';try{const u=new URL(raw);if(u.protocol==='https:'&&['instagram.com','www.instagram.com'].includes(u.hostname))return u.href}catch{}return null}
async function upgradeInfo(plan='basic'){
 if(!user){panel('<h1>'+esc(PLANS[plan].name)+'</h1><p>Sign in or start your two-day free trial, then choose this paid plan in your buyer dashboard.</p><a href="/buyer">Buyer sign in</a><button id="back" class="secondary">Back</button>');$('back').onclick=landing;return}
 if(!state?.owner||!state.has_trial||state.suspended){panel('<h1>Subscription access</h1><p>Only the buyer of an eligible, unsuspended account can request a paid plan.</p><button id="back">Back</button>');$('back').onclick=dashboard;return}
 panel('<h1>Choose your subscription</h1><p class="muted">30 days for both accounts. Pay via UPI and submit your reference. Access starts only after bank verification; no automatic renewal.</p><div id="paymentArea"><p>Loading payment history…</p></div><button class="secondary" id="back">Back</button>');
 $('back').onclick=dashboard;const area=$('paymentArea');
 try{
 const rows=await rpc('ju18_payment_list');if(!area.isConnected)return;
 const pending=rows.find(r=>r.status==='pending');
 const history=rows.length?'<h2>Payment history</h2>'+rows.map(r=>'<div class="account-card"><strong>'+esc(PLANS[r.plan]?.name)+' · ₹'+esc(r.amount)+'</strong><p>'+esc(r.status==='approved'?'Approved':r.status==='rejected'?(r.refunded_at?'Refund recorded':'Rejected · refund review'):'Pending verification')+' · '+esc(formatDate(r.submitted_at))+'</p><small>UPI reference: '+esc(r.reference)+'</small>'+(r.valid_until?'<p>Access until '+esc(formatDate(r.valid_until))+'</p>':'')+(r.status==='rejected'?'<p>'+esc(r.reason||'Contact support')+'</p>'+(r.refunded_at?'<p>Refund recorded: ₹'+esc(r.refund_amount)+' · '+esc(r.refund_reference)+'</p>':'<p>Contact support to reconcile any confirmed bank credit. Do not pay again until it is resolved.</p>'):'')+'</div>').join(''):'';
 if(pending){area.innerHTML='<div class="account-card"><h2>Payment pending verification</h2><p>Do not pay again. Orange Pixel will check the bank receipt before activating access.</p><button id="paymentRefresh" class="secondary">Check status</button></div>'+history;$('paymentRefresh').onclick=()=>upgradeInfo(plan);return}
 if(!cfg.paymentsEnabled||!await rpc('ju20_payment_status')){if(!area.isConnected)return;area.innerHTML='<p>Payment collection is not enabled. Do not send money. <a href="/grievance">Contact support</a> for access.</p>'+history;return}
 let activePaid=['basic','premium'].includes(state.plan)&&days(state.valid_until)>0;
 if(activePaid)plan=state.plan;
 let checkout;try{checkout=await rpc('ju24_checkout_allowed',{p_plan:plan})}catch(e){if(e.code!=='ACCESS_DENIED'||activePaid)throw e;plan=plan==='basic'?'premium':'basic';checkout=await rpc('ju24_checkout_allowed',{p_plan:plan});activePaid=true}if(!area.isConnected)return;
 area.innerHTML='<form id="paymentForm"><h2>Choose your plan</h2><label for="paymentPlan">Subscription plan</label><select id="paymentPlan"><option value="basic">Basic · ₹49</option><option value="premium">Premium · ₹99</option></select><p id="paymentDetails" class="hint"></p><div class="account-card"><p>Payee UPI ID: <strong id="upiPayee"></strong></p><a id="upiPay" class="buyer-open-chat">Open UPI app</a><p class="hint">On devices without a UPI app, pay to the displayed UPI ID from an appropriate payment app. Verify the registered payee and exact amount before paying. Return here after a successful payment.</p></div><label for="paymentReference">UPI transaction reference ID (12 digits)</label><input id="paymentReference" inputmode="numeric" pattern="[0-9]{12}" maxlength="12" autocomplete="off" required placeholder="12-digit UPI reference"><p class="hint">Find the reference/RRN in your successful bank payment details. Never share your PIN or OTP.</p><label class="check"><input id="paymentConfirm" type="checkbox" required> I confirm I paid the shown amount to the displayed UPI ID and accept the <a href="/terms" target="_blank" rel="noopener noreferrer">payment and refund terms</a>.</label><button type="submit">Submit for verification</button></form>'+history;
 const select=$('paymentPlan');select.value=plan;select.disabled=activePaid;
 $('upiPayee').textContent=checkout.upiId;
 const draw=()=>{const chosen=select.value,amount=PAYMENT_PLANS[chosen];$('paymentDetails').textContent=chosen==='basic'?'Text, photos, reactions and safety controls.':'Everything in Basic, plus voice notes, calls and shared features.';$('upiPay').href=paymentLink(checkout.upiId,chosen);$('upiPay').textContent='Pay ₹'+amount+' via UPI';$('paymentReference').value='';$('paymentConfirm').checked=false};
 select.onchange=()=>upgradeInfo(select.value);draw();
 $('paymentForm').onsubmit=e=>{e.preventDefault();busy(e.target.querySelector('button'),async()=>{
 const reference=$('paymentReference').value.trim();if(!validReference(reference)||!$('paymentConfirm').checked)throw Error('Confirm payment and enter a valid 12-digit reference.');
 await rpc('ju19_submit_payment',{p_plan:select.value,p_reference:reference,p_quote_amount:PAYMENT_PLANS[select.value]});await upgradeInfo(select.value);
 })};
 }catch(e){if(area.isConnected)area.textContent=e.message||'Could not load payment status.'}
}
function planScreen(){panel('<h1>Your plan</h1><div class="plan-info"><div><strong>'+esc(PLANS[state.plan]?.name||'Trial')+'</strong><small>'+formatDate(state.valid_until)+'</small></div><b>'+days(state.valid_until)+' days</b></div><p>Basic ₹49/30 days · Premium ₹99/30 days. No automatic billing.</p><div class="stack"><button id="upgrade" class="secondary">Manage subscription</button><button id="changePassword" class="secondary">Change my password</button><button id="back">Back</button></div>');$('upgrade').onclick=()=>upgradeInfo(state.plan==='premium'?'premium':'basic');$('changePassword').onclick=changePasswordScreen;$('back').onclick=dashboard}
function changePasswordScreen(){
 panel('<h1>Change my password</h1><p>Choose a private permanent password. For security, sign in again if your session is more than ten minutes old.</p><form id="changePwForm"><label for="oldPw">Current password</label><input id="oldPw" type="password" autocomplete="current-password" required><label for="changedPw">New password</label><input id="changedPw" type="password" minlength="4" autocomplete="new-password" required><label for="changedConfirm">Confirm password</label><input id="changedConfirm" type="password" minlength="4" autocomplete="new-password" required><p class="hint">'+permanentHint+'</p><button type="submit">Save password</button></form><button id="back" class="secondary">Back</button>');
 $('back').onclick=planScreen;$('changePwForm').onsubmit=e=>{e.preventDefault();busy(e.target.querySelector('button'),async()=>{
  const password=$('changedPw').value;if(!newPasswordOk(password,minimumPassword)||password!==$('changedConfirm').value)throw Error('Choose matching passwords of at least ' + minimumPassword + ' characters.');
  await localRequest('/api/session/password',{userId:user.id,currentPassword:$('oldPw').value,password});await logout();
 })};
}
function expired(){panel('<h1>'+(state.suspended?'Account paused':state.has_trial?'Your access has ended':'Connection unavailable')+'</h1><p>Chat access is paused. Existing messages are not erased by trial expiry. No charge or automatic renewal will occur.</p><div class="stack"><button id="upgrade">Manage subscription</button><button id="retry" class="secondary">Check access again</button>'+(state.space?'<button id="safety" class="quiet">Safety / close space</button>':'')+'</div><p class="hint">Basic ₹49 and Premium ₹99 for 30 days. Payments require manual approval.</p>');$('upgrade').onclick=()=>upgradeInfo('basic');$('retry').onclick=dashboard;if($('safety'))$('safety').onclick=safetyDialog}
// Admin presentation only. All reads and changes still use the admin-checked RPCs.
export function adminAccess(row,now=Date.now()){
 if(row.removed)return 'removed';
 if(row.has_grant===false)return 'setup';
 if(row.suspended)return 'suspended';
 if(Date.parse(row.trial_until)>now)return 'trial';
 if(Date.parse(row.paid_until)>now&&['basic','premium'].includes(row.paid_plan))return row.paid_plan;
 return 'expired';
}
export function adminSummary(rows,reports,now=Date.now()){
 const counts={owners:rows.length,trial:0,basic:0,premium:0,suspended:0,expired:0,removed:0,setup:0,paired:0,pending:0};
 for(const row of rows){counts[adminAccess(row,now)]++;if(row.partner)counts.paired++}
 counts.pending=reports.filter(r=>!r.reviewed_at).length;return counts;
}
export function adminFilter(rows,query='',filter='all',now=Date.now()){
 const term=query.trim().toLowerCase();
 return rows.filter(r=>(filter==='all'||adminAccess(r,now)===filter)&&(!term||[r.username,r.partner,r.email].some(value=>String(value||'').toLowerCase().includes(term))));
}
export function adminChangeError(action,days,reason){
 if(!['basic','premium','extend_trial','revoke_grant','suspend','resume'].includes(action))return 'Choose an action.';
 if(typeof reason!=='string'||reason.trim().length<3||reason.trim().length>250)return 'Enter a reason (3–250 characters).';
 if(['basic','premium','extend_trial'].includes(action)){if(!Number.isInteger(days)||days<1||days>365)return 'Choose 1–365 whole days.'}
 else if(days!==null)return 'This action does not accept a duration.';
 return '';
}
// Bound dashboard reads below the server's five-operation per-user ceiling.
export const ADMIN_READS={accounts:'ju10_admin_list',activity:'ju13_admin_metrics',reports:'ju10_admin_reports',audit:'ju12_admin_audit',feedback:'ju13_admin_feedback',payments:'ju18_admin_payments'};
export async function loadAdminReads(call,{keys=Object.keys(ADMIN_READS),active=()=>true,onResult=()=>{}}={}){
 const queue=[...new Set(keys)].filter(k=>Object.hasOwn(ADMIN_READS,k));const results={};
 async function worker(){
  while(queue.length&&active()){
   const key=queue.shift();let result;
   try{
    const value=await call(ADMIN_READS[key]);
    if(key==='activity'?(!value||typeof value!=='object'||Array.isArray(value)):!Array.isArray(value))throw Error('Unexpected data response.');
    result={ok:true,value};
   }catch(error){result={ok:false,error:error?.message||'Request failed.'}}
   if(!active())return;
   results[key]=result;onResult(key,result);
  }
 }
 await Promise.all([worker(),worker()]);
 return results;
}
const adminLabels={trial:'Free trial',basic:'Basic grant',premium:'Premium grant',suspended:'Suspended',expired:'Expired',removed:'Removed',setup:'Awaiting setup'};
const adminChip=(key)=>'<span class="adm-chip adm-'+key+'">'+esc(adminLabels[key]||key)+'</span>';
const adminIcon=(name)=>iconMarkup(name);
async function adminDashboard(){
 if(!user||state?.admin!==true||!adminRoute())return;
 show('<div class="adm-shell"><aside class="adm-side"><div class="adm-brand">'+brand+'</div><div class="adm-nav"><button id="admActivity" aria-label="Live activity" title="Live activity">'+adminIcon('activity')+'<span class="adm-nav-label">Live activity</span></button><button id="admAccounts" aria-label="Accounts" title="Accounts" aria-current="page">'+adminIcon('users')+'<span class="adm-nav-label">Accounts</span></button><button id="admReports" aria-label="Safety reports" title="Safety reports">'+adminIcon('shield')+'<span class="adm-nav-label">Safety reports</span><span id="admPending" class="adm-nav-count" hidden></span></button><button id="admFeedback" aria-label="User feedback" title="User feedback">'+adminIcon('chat')+'<span class="adm-nav-label">User feedback</span><span class="adm-nav-count" id="admFeedbackPending" hidden></span></button><button id="admAudit" aria-label="Audit log" title="Audit log">'+adminIcon('document')+'<span class="adm-nav-label">Audit log</span></button><button id="admPayments" aria-label="Payments" title="Payments">'+adminIcon('plan')+'<span class="adm-nav-label">Payments</span></button><button id="admAppearance" aria-label="Site appearance" title="Site appearance">'+adminIcon('appearance')+'<span class="adm-nav-label">Site appearance</span></button><button id="admPrivacy" aria-label="Privacy &amp; security" title="Privacy &amp; security">'+adminIcon('lock')+'<span class="adm-nav-label">Privacy &amp; security</span></button></div><div class="adm-side-bottom"><span class="adm-operator">Operator console</span>'+themeButton+'<button id="admLogout" aria-label="Sign out" title="Sign out">'+adminIcon('logout')+'<span class="adm-nav-label">Sign out</span></button></div></aside><section class="adm-main" aria-label="Administration"><header class="adm-head"><div><p class="adm-context">Orange Pixel / Administration</p><h1>Accounts</h1></div><button id="admRefresh" class="adm-secondary">'+adminIcon('refresh')+' Refresh</button></header><div class="adm-metrics" id="admMetrics" aria-label="Account summary"></div><div class="adm-notice">Two-day trials start automatically. Only verified bank payments activate subscriptions.</div><div id="admStatus" class="adm-status" role="status" hidden></div><section class="adm-card" id="admContent" aria-label="Account management"><p class="adm-empty">Loading accounts…</p></section><p class="adm-foot">Activity counts use all records. Account, report, feedback and audit lists show up to 100 recent records.</p></section></div>','admin-page');
 const version=screenVersion,active=()=>version===screenVersion&&!!user&&state?.admin===true&&adminRoute();
 let rows=[],reports=[],audit=[],feedback=[],payments=[],metrics=null,feedbackFilter='pending',metricsLoading=false,tab='accounts',filter='all',query='',reportFilter='pending',loading=false,mutating=false,dialog=null,appearanceDraft=siteAppearance,appearanceLoading=false,appearanceConfirmed=false;
 const readState={},readError={};
 const tabKeys=()=>Object.hasOwn(ADMIN_READS,tab)?[tab]:[];
 const fresh=(k)=>readState[k]==='ready',has=(k)=>fresh(k)||readState[k]==='stale';
 const node=id=>$(id);
 const setStatus=(message,type='info')=>{if(!active())return;const n=node('admStatus');n.textContent=message;n.hidden=!message;n.dataset.kind=type};
 const setLocks=()=>{if(active()){node('admRefresh').disabled=loading||mutating||metricsLoading;node('admLogout').disabled=mutating;node('admContent').querySelectorAll('[data-manage],[data-review],[data-feedback-review],[data-payment-approve],[data-payment-reject],[data-refund],#admAddBuyer').forEach(b=>b.disabled=loading||mutating||metricsLoading||tabKeys().some(k=>!fresh(k)))}};
 const dateLabel=(d)=>d&&Number.isFinite(Date.parse(d))?formatDate(d):'—';
 function drawMetrics(){
  const c=adminSummary(rows,reports);
  const tiles=[['Space owners',c.owners,'plan','Recent buyer records','accounts'],['Free trials',c.trial,'history','In returned owner records','accounts'],['Active grants',c.basic+c.premium,'heart',c.basic+' Basic · '+c.premium+' Premium','accounts'],['Pending reports',c.pending,'shield','In returned reports','reports'],['Registered accounts',metrics?.registered_users??'—','users','Activated usernames','activity'],['Online now',metrics?.online_users??'—','activity','Last 45 seconds','activity']];
  node('admMetrics').innerHTML=tiles.map(([label,number,icon,detail,key])=>'<div class="adm-metric"><div><span>'+label+'</span><span class="adm-metric-icon">'+adminIcon(icon)+'</span></div><strong>'+ (has(key)?number:'—') +'</strong><small>'+ (has(key)?esc(detail+(fresh(key)?'':' · stale')):readError[key]?'Unavailable':'Not loaded') +'</small></div>').join('');
  node('admPending').hidden=!has('reports')||!c.pending;node('admPending').textContent=c.pending;const fp=metrics?.feedback_pending||0;node('admFeedbackPending').hidden=!fp;node('admFeedbackPending').textContent=fp;
 }
 function renderRows(){
  const result=adminFilter(rows,query,filter);const body=node('admRows');if(!body)return;
  node('admResult').textContent=result.length+' of '+rows.length+' owners';
  body.innerHTML=result.length?result.map(r=>{
   const key=adminAccess(r),name=r.username||r.email||'Owner',initial=String(name).slice(0,1).toUpperCase(),grant=['basic','premium'].includes(r.paid_plan)?(r.paid_plan==='basic'?'Basic':'Premium'):'No grant';
   return '<tr><td><div class="adm-person"><span class="adm-avatar">'+esc(initial)+'</span><div><strong>'+esc(name)+'</strong><small>'+esc(r.partner?'Partner: '+r.partner+(r.partner_removed?' (removed)':''):'No connected partner')+'</small></div></div></td><td>'+adminChip(key)+'</td><td><strong>'+esc(dateLabel(r.trial_until))+'</strong><small>Trial ends</small></td><td><strong>'+esc(grant)+'</strong><small>'+esc(r.paid_until?'Until '+dateLabel(r.paid_until):'—')+'</small></td><td class="adm-row-action"><button class="adm-secondary" data-manage="'+esc(r.owner_id)+'">Manage</button></td></tr>';
  }).join(''):'<tr><td colspan="5" class="adm-empty">'+(rows.length?'No matching accounts.':'No trial owners yet.')+'</td></tr>';
  body.querySelectorAll('[data-manage]').forEach(b=>b.onclick=()=>{const row=rows.find(r=>r.owner_id===b.dataset.manage);if(row&&!loading&&!mutating)manage(row)});setLocks();
 }
 function draw(){
  if(!active())return;drawMetrics();
  node('admActivity').setAttribute('aria-current',tab==='activity'?'page':'false');node('admFeedback').setAttribute('aria-current',tab==='feedback'?'page':'false');node('admAccounts').setAttribute('aria-current',tab==='accounts'?'page':'false');node('admReports').setAttribute('aria-current',tab==='reports'?'page':'false');node('admAudit').setAttribute('aria-current',tab==='audit'?'page':'false');node('admPayments').setAttribute('aria-current',tab==='payments'?'page':'false');node('admPrivacy').setAttribute('aria-current',tab==='privacy'?'page':'false');node('admAppearance').setAttribute('aria-current',tab==='appearance'?'page':'false');
  app.querySelector('.adm-head h1').textContent=({activity:'Live activity',accounts:'Accounts',reports:'Safety reports',feedback:'User feedback',audit:'Audit log',payments:'UPI payments',appearance:'Site appearance',privacy:'Privacy & security'})[tab];
  const content=node('admContent');
  if(tab==='appearance'){drawAppearance(content);return}
  const needed=tabKeys(),missing=needed.filter(k=>!has(k));
  if(missing.length){content.innerHTML='<p class="adm-empty">'+esc(missing.some(k=>readError[k])?missing.map(k=>readError[k]).filter(Boolean).join(' · ')+' Press Refresh to retry.':loading?'Loading '+tab+'…':'Data not loaded. Press Refresh to retry.')+'</p>';setLocks();return}
  if(tab==='activity'){
   const m=metrics||{};const metricsList=[['Online now',m.online_users,'Active chat accounts in the last 45 seconds'],['Registered accounts',m.registered_users,'Activated usernames'],['Open spaces',m.open_spaces,'Not closed'],['Active calls',m.active_calls,'Both participants seen recently'],['Messages in 24 hours',m.messages_24h,'Counts only, no message contents'],['New trials in 24 hours',m.new_trials_24h,'Trial owners'],['Reviews',m.rating_count,'Submitted ratings'],['Average review',m.rating_average==null?'—':m.rating_average+' / 5','All submitted reviews']];
   content.innerHTML='<div class="adm-card-head"><div><h2>Platform activity</h2><p id="admSample">Updates every 30 seconds while this page is visible.</p></div><span class="adm-live-dot" aria-label="Activity feed"></span></div><div class="adm-live-grid">'+metricsList.map(([label,value,detail])=>'<article class="adm-live-tile"><span>'+label+'</span><strong>'+esc(value??'—')+'</strong><small>'+detail+'</small></article>').join('')+'</div>';
   node('admSample').textContent=readError.activity?'Live refresh unavailable · last successful data shown':metrics?.sampled_at?'Last updated '+new Date(metrics.sampled_at).toLocaleTimeString()+' · refreshes every 30 seconds':'Waiting for activity data…';
  }else if(tab==='accounts'){
   const c=adminSummary(rows,reports);
   content.innerHTML='<div class="adm-card-head"><div><h2>Space owners</h2><p>'+c.paired+' connected partners · '+c.setup+' awaiting setup · '+c.removed+' removed</p></div><div class="actions"><span id="admResult" class="adm-result"></span><button id="admAddBuyer" type="button">Add buyer</button></div></div><div class="adm-toolbar"><input id="admSearch" type="search" aria-label="Search accounts" placeholder="Search username or email" value="'+esc(query)+'"><select id="admFilter" aria-label="Filter by access status">'+[['all','All statuses'],['trial','Free trial'],['basic','Basic grant'],['premium','Premium grant'],['suspended','Suspended'],['expired','Expired'],['setup','Awaiting setup'],['removed','Removed']].map(([k,v])=>'<option value="'+k+'"'+(filter===k?' selected':'')+'>'+v+'</option>').join('')+'</select></div><div class="adm-table-scroll"><table class="adm-table"><thead><tr><th>Account</th><th>Access</th><th>Trial</th><th>Complimentary grant</th><th>Action</th></tr></thead><tbody id="admRows"></tbody></table></div>';
   node('admAddBuyer').onclick=addBuyer;node('admSearch').oninput=e=>{query=e.target.value;renderRows()};node('admFilter').onchange=e=>{filter=e.target.value;renderRows()};renderRows();
  }else if(tab==='reports'){
   const pending=reports.filter(r=>!r.reviewed_at).length,visible=reports.filter(r=>reportFilter==='all'||(reportFilter==='pending'?!r.reviewed_at:!!r.reviewed_at));
   content.innerHTML='<div class="adm-card-head"><div><h2>Safety reports</h2><p>'+pending+' pending · '+(reports.length-pending)+' reviewed</p></div><select id="admReportFilter" aria-label="Filter safety reports"><option value="pending">Pending</option><option value="reviewed">Reviewed</option><option value="all">All reports</option></select></div><div class="adm-reports">'+(visible.length?visible.map(r=>'<article class="adm-report"><div class="adm-report-top"><span class="adm-chip '+(r.reviewed_at?'adm-basic':'adm-trial')+'">'+(r.reviewed_at?'Reviewed':'Pending')+'</span><small>'+esc(dateLabel(r.created_at))+'</small></div><p>'+esc(r.reason||'No reason provided')+'</p><details><summary>Report details</summary><dl><dt>Reporter ID</dt><dd>'+esc(r.reporter_id||'—')+'</dd><dt>Reported account ID</dt><dd>'+esc(r.reported_id||'—')+'</dd></dl></details>'+(r.reviewed_at?'<small>Reviewed '+esc(dateLabel(r.reviewed_at))+'</small>':'<button class="adm-secondary" data-review="'+esc(r.id)+'">Mark reviewed</button>')+'</article>').join(''):'<p class="adm-empty">'+(reportFilter==='pending'?'No pending reports.':'No matching reports.')+'</p>')+'</div>';
   node('admReportFilter').value=reportFilter;node('admReportFilter').onchange=e=>{reportFilter=e.target.value;draw()};
   content.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>{if(confirm('Mark this report reviewed?'))void mutate('ju10_admin_mark_report',{p_id:b.dataset.review},'Report marked reviewed.')});setLocks();
  }else if(tab==='feedback'){
   const list=feedback.filter(r=>feedbackFilter==='all'||(feedbackFilter==='pending'?!r.reviewed_at:!!r.reviewed_at));
   content.innerHTML='<div class="adm-card-head"><div><h2>User feedback</h2><p>Latest '+feedback.length+' reviews, bugs and suggestions</p></div><select id="admFeedbackFilter" aria-label="Filter feedback"><option value="pending">Pending</option><option value="reviewed">Reviewed</option><option value="all">All feedback</option></select></div><div class="adm-reports">'+(list.length?list.map(r=>'<article class="adm-report"><div class="adm-report-top"><strong>'+esc(r.username||'Account')+'</strong><small>'+esc(dateLabel(r.created_at))+'</small></div><span class="adm-chip">'+esc(r.category)+'</span>'+(r.rating!=null?' <span class="adm-chip adm-trial">'+esc(r.rating)+' / 5</span>':'')+'<p>'+esc(r.message)+'</p>'+(r.reviewed_at?'<span class="adm-chip adm-basic">Reviewed</span>':'<button class="adm-secondary" data-feedback-review="'+esc(r.id)+'">Mark reviewed</button>')+'</article>').join(''):'<p class="adm-empty">No matching feedback.</p>')+'</div>';
   node('admFeedbackFilter').value=feedbackFilter;node('admFeedbackFilter').onchange=e=>{feedbackFilter=e.target.value;draw()};
   content.querySelectorAll('[data-feedback-review]').forEach(b=>b.onclick=()=>{if(confirm('Mark this feedback reviewed?'))void mutate('ju13_admin_review_feedback',{p_id:b.dataset.feedbackReview},'Feedback marked reviewed.')});setLocks();
  }else if(tab==='payments'){
   const pending=payments.filter(p=>p.status==='pending').length;
   const total=payments.filter(p=>p.status==='approved').reduce((sum,p)=>sum+Number(p.amount),0);
   content.innerHTML='<div class="adm-card-head"><div><h2>Manual UPI payments</h2><p>'+pending+' pending · ₹'+total+' verified across latest records</p><p>Check your bank receipt against the exact reference and amount. Never approve solely from a screenshot.</p></div></div><div class="adm-reports">'+(payments.length?payments.map(p=>'<article class="adm-report"><div class="adm-report-top"><strong>'+esc(p.username||p.owner_id)+' · '+esc(p.plan)+' · ₹'+esc(p.amount)+'</strong><span>'+esc(p.status)+'</span></div><p>Reference: <strong>'+esc(p.reference)+'</strong></p><small>'+esc(formatDate(p.submitted_at))+'</small>'+(p.reason?'<p>'+esc(p.reason)+'</p>':'')+(p.status==='pending'?'<div class="actions"><button data-payment-approve="'+esc(p.id)+'">Verify &amp; approve</button><button class="secondary" data-payment-reject="'+esc(p.id)+'">Reject</button></div>':p.status==='rejected'?(p.refunded_at?'<p>Refund recorded: ₹'+esc(p.refund_amount)+' · '+esc(p.refund_reference)+'</p>':'<p>Reconcile the actual bank credit and refund the original payer if applicable.</p><button class="secondary" data-refund="'+esc(p.id)+'">Record completed refund</button>'):'')+'</article>').join(''):'<p class="adm-empty">No submitted payments.</p>')+'</div>';
   content.querySelectorAll('[data-refund]').forEach(b=>b.onclick=()=>{
    const p=payments.find(r=>r.id===b.dataset.refund);if(!p||mutating||loading)return;
    if(!confirm('Only record a refund after successfully returning the verified bank credit to the original payer. This does NOT send money. Continue?'))return;
    const reference=prompt('Actual completed refund UPI reference (12 digits):');if(!validReference(reference||''))return;
    const amount=Number(prompt('Actual amount refunded (₹, whole rupees):'));if(!Number.isInteger(amount)||amount<=0)return;
    void mutate('ju24_admin_record_refund',{p_id:p.id,p_reference:reference,p_amount:amount},'Completed refund recorded.');
   });
   content.querySelectorAll('[data-payment-approve],[data-payment-reject]').forEach(b=>b.onclick=()=>{
    const approve=!!b.dataset.paymentApprove,p=payments.find(r=>r.id===(b.dataset.paymentApprove||b.dataset.paymentReject));if(!p||mutating||loading)return;
    const bank=approve?prompt('Enter actual bank amount received for reference '+p.reference+' (₹):'):null;
    if(approve&&(bank===null||Number(bank)!==Number(p.amount)))return alert('Bank amount must match. Do not approve.');
    const reason=prompt(approve?'Record bank verification reason (no sensitive banking details):':'Reason for rejection (visible to buyer):');
    if(!reason||reason.trim().length<3||reason.trim().length>250)return;
    if(!confirm(approve?'Confirm bank receipt and add 30 days for both accounts?':'Reject payment? This does not send a refund. Reconcile any actual credit and return it to the verified original payer.'))return;
    void mutate('ju18_admin_payment_review',{p_id:p.id,p_approve:approve,p_bank_amount:approve?Number(bank):null,p_reason:reason.trim()},approve?'Payment approved.':'Payment rejected. Reconcile any actual bank credit and record the refund after it is sent.');
   });setLocks();
  }else if(tab==='audit'){
   content.innerHTML='<div class="adm-card-head"><div><h2>Operator activity</h2><p>Latest '+audit.length+' grant and access changes</p></div></div><div class="adm-reports">'+(audit.length?audit.map(r=>{let info;try{info=JSON.parse(r.changes)}catch{info={action:r.changes}}return '<article class="adm-report"><div class="adm-report-top"><strong>'+esc(r.username||'Space owner')+'</strong><small>'+esc(dateLabel(r.created_at))+'</small></div><p>'+esc(String(info?.action||'Account change').replaceAll('_',' '))+(info?.days?' · '+esc(info.days)+' days':'')+'</p>'+(info?.reason?'<p class="adm-caption">'+esc(info.reason)+'</p>':'')+'<details><summary>Audit details</summary><dl><dt>Operator ID</dt><dd>'+esc(r.actor||'Unavailable')+'</dd><dt>Owner ID</dt><dd>'+esc(r.owner_id)+'</dd></dl></details></article>'}).join(''):'<p class="adm-empty">No access changes recorded.</p>')+'</div>';
  }else{
   content.innerHTML='<div class="adm-card-head"><div><h2>Privacy &amp; security</h2><p>Current security capabilities</p></div></div><div class="adm-reports"><article class="adm-report"><strong>Account access</strong><p>Room-scoped access checks, administrator-only actions and an operator audit log.</p></article><article class="adm-report"><strong>Transport and storage</strong><p>Hosted Supabase connections use HTTPS and its platform storage encryption. Production deployment needs HTTPS.</p></article><article class="adm-report"><strong>Standard private chat</strong><p>New text and media are not end-to-end encrypted. Authorized database operators can access them. Older encrypted records remain unchanged and require the original key to read.</p></article><article class="adm-report"><strong>Server secrets</strong><p>Keep .env out of public repositories. Rotate exposed secret keys and use separate admin credentials.</p></article></div>';
  }
 }
 function drawAppearance(content){
  const current=siteAppearance==='christmas'?'Christmas Edition':'Original';
  content.innerHTML='<div class="adm-card-head"><div><h2>Theme studio</h2><p>Choose the appearance customers see across Just Us. Their light or dark preference stays intact.</p></div><span class="appearance-current" role="status">'+(appearanceLoading?'Checking…':appearanceConfirmed?'Live: '+current:'Theme unconfirmed')+'</span></div><fieldset class="appearance-options" aria-label="Website appearance"><legend class="appearance-legend">Choose a theme</legend><label class="appearance-option"><input type="radio" name="site-appearance" value="classic" '+(appearanceDraft==='classic'?'checked':'')+'><div class="appearance-preview preview-classic" aria-hidden="true"><span class="ap-wordmark">Just Us<span>.</span></span><span class="ap-demo"><i></i><i></i><i></i></span></div><div class="appearance-description"><strong>Original</strong><span>Our current clean, minimal design.</span></div></label><label class="appearance-option"><input type="radio" name="site-appearance" value="christmas" '+(appearanceDraft==='christmas'?'checked':'')+'><div class="appearance-preview preview-christmas" aria-hidden="true"><span class="ap-wordmark">Just Us<span> ✦</span></span><span class="ap-demo"><i></i><i></i><i></i></span></div><div class="appearance-description"><strong>Christmas Edition</strong><span>Evergreen, warm gold and festive details.</span></div></label></fieldset><div class="appearance-actions"><button id="admApplyAppearance" type="button">Apply site theme</button><button id="admReloadAppearance" class="adm-secondary" type="button">Check current theme</button></div><p class="appearance-help">Changes take effect when visitors reload the app. Plan prices, entitlements and payment settings are not changed.</p>';
  const inputs=[...content.querySelectorAll('input[name="site-appearance"]')],apply=node('admApplyAppearance'),refresh=node('admReloadAppearance');
  const locks=()=>{for(const input of inputs)input.disabled=appearanceLoading||mutating||!appearanceConfirmed;apply.disabled=appearanceLoading||mutating||!appearanceConfirmed||appearanceDraft===siteAppearance;refresh.disabled=mutating||appearanceLoading};
  for(const input of inputs)input.onchange=()=>{appearanceDraft=input.value;locks()};
  refresh.onclick=()=>openAppearance();
  apply.onclick=async()=>{
   if(!active()||!appearanceConfirmed||appearanceLoading||mutating||!validAppearance(appearanceDraft)||appearanceDraft===siteAppearance)return;
   const chosen=appearanceDraft;if(!confirm('Switch the public website to '+(chosen==='christmas'?'Christmas Edition':'Original')+'?'))return;
   mutating=true;setLocks();locks();
   try{
    const id=user.id;const result=await localRequest('/api/theme',{userId:id,theme:chosen});
    if(!active()||user.id!==id)return;
    if(result.theme!==chosen)throw Error('Appearance could not be confirmed.');
    appearanceEpoch++;applyAppearance(result.theme);appearanceReadAt=Date.now();appearanceDraft=siteAppearance;appearanceConfirmed=true;setStatus('Site appearance updated.','success');
   }catch(e){if(active()){appearanceConfirmed=false;setStatus((e?.message||'Appearance update failed.')+' Check current theme before trying again.','error')}}
   finally{mutating=false;if(active()){setLocks();if(tab==='appearance')draw()}}
  };locks();
 }
 async function openAppearance(){
  if(!active()||appearanceLoading||mutating)return;
  tab='appearance';appearanceLoading=true;appearanceConfirmed=false;setStatus('');draw();
  try{await refreshAppearance(true);if(active()){appearanceDraft=siteAppearance;appearanceConfirmed=true}}
  catch(e){if(active())setStatus(e.message||'Could not load theme.','error')}
  finally{appearanceLoading=false;if(active()&&tab==='appearance')draw()}
 }
 function receiveRead(key,result){
  if(result.ok){
   if(key==='accounts')rows=result.value;
   else if(key==='activity')metrics=result.value;
   else if(key==='reports')reports=result.value;
   else if(key==='audit')audit=result.value;
   else if(key==='feedback')feedback=result.value;
   else if(key==='payments')payments=result.value;
   
   readState[key]='ready';delete readError[key];
  }else{readState[key]=has(key)?'stale':'error';readError[key]=result.error}
 }
 async function load(message=''){
  if(!active()||loading||metricsLoading)return;loading=true;setLocks();setStatus('Refreshing dashboard…');draw();
  try{
   const keys=[...new Set([...tabKeys(),...Object.keys(ADMIN_READS)])];
   await loadAdminReads(rpc,{keys,active,onResult:(key,result)=>{
    receiveRead(key,result);drawMetrics();
    if(tabKeys().includes(key))draw();
   }});
   if(!active())return;
   const failed=keys.filter(k=>readError[k]);
   setStatus(failed.length?(message?message+' ':'')+'Unavailable: '+failed.map(k=>k+' ('+readError[k]+')').join('; ')+'. Other data is available; refresh to retry.':message||'Updated '+new Date().toLocaleTimeString(),failed.length?'error':'success');
  }finally{loading=false;if(active()){draw();setLocks()}}
 }
 async function mutate(name,args,message){
  if(!active()||mutating||loading||metricsLoading||tabKeys().some(k=>!fresh(k)))return;mutating=true;setLocks();
  if(dialog?.open)dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{await rpc(name,args);if(!active())return;dialog?.close();await load(message)}
  catch(e){if(active()){dialog?.close();setStatus('Action could not be confirmed: '+(e?.message||'Try again.')+' Refresh before repeating.','error');for(const key of Object.keys(readState))if(has(key))readState[key]='stale';draw()}}
  finally{mutating=false;setLocks()}
 }
 function accountDialog(heading,fields,onSubmit){
  if(!active()||loading||mutating||dialog?.open)return;
  const d=document.createElement('dialog');dialog=d;d.className='adm-dialog';
  d.innerHTML='<div class="adm-dialog-head"><h2>'+esc(heading)+'</h2><button data-cancel type="button" class="adm-secondary" aria-label="Close">Close</button></div><form>'+fields+'<p class="status" id="accountError" role="status"></p><button type="submit">Save</button></form>';
  app.append(d);d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null});d.querySelector('[data-cancel]').onclick=()=>{if(!mutating)d.close()};d.addEventListener('cancel',e=>{if(mutating)e.preventDefault()});
  d.querySelector('form').onsubmit=async e=>{
   e.preventDefault();if(mutating||loading)return;mutating=true;setLocks();
   const button=e.target.querySelector('button[type=submit]');button.disabled=true;node('accountError').textContent='';
   try{await onSubmit();if(!active())return;d.close();await load('Account updated and audited.')}
   catch(err){if(active()&&d.open)node('accountError').textContent=err.message||'Account operation failed. Refresh before trying again.'}
   finally{mutating=false;button.disabled=false;setLocks()}
  };
  d.showModal();
 }
 function addBuyer(){
  accountDialog('Add buyer','<p>Approve a buyer by email. They verify their email and choose both permanent logins. Access starts when setup is complete.</p><label for="buyerEmail">Buyer email</label><input id="buyerEmail" type="email" required><label for="buyerPlan">Access type</label><select id="buyerPlan"><option value="trial">Free trial</option><option value="basic">Basic grant</option><option value="premium">Premium grant</option></select><label for="buyerDays">Duration (days)</label><input id="buyerDays" type="number" min="1" max="365" step="1" value="2" required><label for="buyerReason">Reason / manual approval note</label><textarea id="buyerReason" minlength="3" maxlength="250" required></textarea>',()=>localRequest('/api/accounts',{userId:user.id,action:'add-buyer',email:node('buyerEmail').value,plan:node('buyerPlan').value,days:Number(node('buyerDays').value),reason:node('buyerReason').value}));
  if(node('buyerPlan'))node('buyerPlan').onchange=()=>{node('buyerDays').value=node('buyerPlan').value==='trial'?'2':'30'};
 }
 function addPartner(row){
  accountDialog('Add permanent partner',partnerFields('adminPartner'),()=>localRequest('/api/accounts',{userId:user.id,ownerId:row.owner_id,...partnerData('adminPartner')}));
 }
 function removeUser(row,partner){
  const target=partner?row.partner_id:row.owner_id,removed=partner?row.partner_removed:row.removed,label=partner?row.partner:row.username||row.email||'buyer';
  accountDialog((removed?'Restore ':'Remove ')+label,'<p>'+(removed?'Restore this same account. Chat access still requires a valid plan and both accounts.':'Disable the account and access to the shared chat. Existing records are retained, and no other person receives this room.')+'</p><label for="removeReason">Reason</label><textarea id="removeReason" minlength="3" maxlength="250" required></textarea><label class="check"><input type="checkbox" required> Confirm '+(removed?'restoration':'removal')+' of this account.</label>',()=>rpc('ju16_admin_set_removed',{p_uid:target,p_removed:!removed,p_reason:node('removeReason').value}));
 }
 function manage(row){
  if(!active()||dialog?.open)return;
  const d=document.createElement('dialog');dialog=d;d.className='adm-dialog';
  const name=row.username||row.email||'Owner',suspend=row.suspended?'resume':'suspend';
  d.innerHTML='<div class="adm-dialog-head"><div><h2>Manage '+esc(name)+'</h2><p>'+esc(row.partner?'Partner: '+row.partner+(row.partner_removed?' (removed)':''):'No connected partner')+'</p></div><button data-cancel class="adm-secondary" aria-label="Close">'+adminIcon('close')+'</button></div><div class="adm-dialog-info">'+adminChip(adminAccess(row))+'<span>Trial ends '+esc(dateLabel(row.trial_until))+'</span><span>Grant ends '+esc(dateLabel(row.paid_until))+'</span></div><div class="stack"><button id="admRemoveOwner" type="button" class="adm-secondary">'+(row.removed?'Restore buyer':'Remove buyer')+'</button>'+(row.partner_id?'<button id="admRemovePartner" type="button" class="adm-secondary">'+(row.partner_removed?'Restore partner':'Remove partner')+'</button>':row.has_grant&&!row.removed?'<button id="admAddPartner" type="button" class="adm-secondary">Add partner</button>':'')+'</div><label for="admAction">Access action</label><select id="admAction"><option value="">Choose action</option><option value="basic">Grant Basic</option><option value="premium">Grant Premium</option><option value="extend_trial">Extend free trial</option><option value="revoke_grant">Revoke complimentary grant</option><option value="'+suspend+'">'+(row.suspended?'Resume access':'Suspend access')+'</option></select><div id="admDaysWrap" hidden><label for="admDays">Duration (days)</label><input id="admDays" type="number" min="1" max="365" step="1" value="30"></div><label for="admReason">Reason for change</label><textarea id="admReason" maxlength="250" rows="2" placeholder="For the operator audit log"></textarea><p id="admActionHint" class="adm-caption">Choose an access action.</p><p id="admActionError" class="status" role="status"></p><button id="admApply" disabled>Apply change</button>';
  app.append(d);d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null});d.querySelector('[data-cancel]').onclick=()=>d.close();
  d.querySelector('#admRemoveOwner').onclick=()=>{d.close();removeUser(row,false)};
  if(d.querySelector('#admRemovePartner'))d.querySelector('#admRemovePartner').onclick=()=>{d.close();removeUser(row,true)};
  if(d.querySelector('#admAddPartner'))d.querySelector('#admAddPartner').onclick=()=>{d.close();addPartner(row)};
  const action=d.querySelector('#admAction'),duration=d.querySelector('#admDays'),reason=d.querySelector('#admReason'),apply=d.querySelector('#admApply'),error=d.querySelector('#admActionError');
  const withDays=()=>['basic','premium','extend_trial'].includes(action.value);
  const update=()=>{d.querySelector('#admDaysWrap').hidden=!withDays();apply.disabled=!action.value||row.has_grant===false||row.removed;error.textContent='';d.querySelector('#admActionHint').textContent=({basic:'Adds days after the later of the trial, current grant or today.',premium:'Adds days after the later of the trial, current grant or today.',extend_trial:'Adds free trial days after current trial expiry or today. Premium trial access takes precedence.',revoke_grant:'Removes only the grant. An active trial is preserved.',suspend:'Pauses access for both partners without deleting records.',resume:'Restores access only if a trial or grant is still valid.'})[action.value]||'Choose an access action.'};
  action.onchange=update;apply.onclick=()=>{const count=withDays()?Number(duration.value):null;const why=reason.value.trim();const invalid=adminChangeError(action.value,count,why);if(invalid){error.textContent=invalid;return}if(confirm('Apply '+action.options[action.selectedIndex].text+' to '+name+'?'))void mutate('ju12_admin_change',{p_owner:row.owner_id,p_action:action.value,p_days:count,p_reason:why},'Account updated and audited.')};update();d.showModal();

 }
 async function refreshMetrics(){
  if(!active()||loading||mutating||metricsLoading||document.hidden||tab!=='activity')return;metricsLoading=true;setLocks();
  try{await loadAdminReads(rpc,{keys:['activity'],active,onResult:receiveRead});if(active()&&tab==='activity')draw()}
  finally{metricsLoading=false;setLocks()}
 }
 node('admActivity').onclick=()=>{tab='activity';draw();void refreshMetrics()};node('admFeedback').onclick=()=>{tab='feedback';draw()};node('admAccounts').onclick=()=>{tab='accounts';draw()};node('admReports').onclick=()=>{tab='reports';draw()};node('admAudit').onclick=()=>{tab='audit';draw()};node('admPayments').onclick=()=>{tab='payments';draw()};node('admPrivacy').onclick=()=>{tab='privacy';draw()};node('admAppearance').onclick=()=>void openAppearance();node('admLogout').onclick=()=>{if(!mutating)logout()};node('admRefresh').onclick=()=>tab==='appearance'?openAppearance():load();
 await load();if(active())poll=setInterval(refreshMetrics,30000);
}
async function together(){
 const space=state.space,version=screenVersion;
 try{
  const data=await rpc('ju10_together_get',{p_space:space});if(version!==screenVersion)return;
  panel('<div class="together-title"><div><h1>Together</h1><p>Our time, our memories.</p></div><span class="together-heart" aria-hidden="true">♡</span></div><section id="trackerCard" class="tracker-card" aria-label="Relationship duration"></section><form id="togetherForm" novalidate><label for="anniversary">Together since</label><input id="anniversary" type="date" value="'+esc(data.anniversary||'')+'"><p class="hint">Choose the date you became a couple. Both accounts share this date.</p><label for="goal">Our shared goal</label><textarea id="goal" maxlength="250" rows="3" placeholder="Something to look forward to, together">'+esc(data.goal||'')+'</textarea><button type="submit" class="primary">Save for both</button></form><div class="tracker-buttons"><button id="back" class="quiet">Back to chat</button><button id="trackerRefresh" class="secondary">Refresh</button></div>');
  const panelEl=app.querySelector('.panel');panelEl.classList.add('together-panel');
  try{if(readTheme()==='dark')panelEl.classList.add('tracker-dark')}catch{}
  const date=$('anniversary'),goal=$('goal'),card=$('trackerCard'),form=$('togetherForm');
  let savedDate=data.anniversary||'',savedGoal=data.goal||'',saving=false;const v=screenVersion;
  const dirty=()=>date.value!==savedDate||goal.value!==savedGoal;
  const changeStatus=(message,success=false)=>{const box=$('statusMsg');if(box){box.classList.toggle('tracker-success',success);status(message)}};
  function draw(){
   const today=trackerToday();date.max=today;
   const stats=relationshipStats(date.value,today);
   if(!stats){card.innerHTML='<div class="tracker-empty"><span aria-hidden="true">♡</span><h2>Every story has a beginning.</h2><p>'+esc(trackerDateError(date.value,today)||'Choose your Together date to start counting.')+'</p></div>';return}
   const nextLabel=new Date(stats.nextDate+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
   card.innerHTML='<div class="tracker-label">'+(date.value!==savedDate?'Preview · not saved':'Days together')+'</div><div class="tracker-total">'+stats.totalDays.toLocaleString('en-IN')+'<span> days</span></div><div class="tracker-units">'+[[stats.years,'Years'],[stats.months,'Months'],[stats.days,'Days']].map(([n,l])=>'<div><strong>'+n+'</strong><small>'+l+'</small></div>').join('')+'</div><div class="tracker-anniversary"><span>'+ (stats.untilAnniversary===0?'Happy anniversary!':'Next anniversary') +'<small>'+esc(nextLabel)+'</small></span><strong>'+ (stats.untilAnniversary===0?'♡':stats.untilAnniversary+' days') +'</strong></div>';
  }
  function edited(){changeStatus('');draw()}
  date.addEventListener('input',edited);goal.addEventListener('input',()=>changeStatus(''));
  $('back').onclick=()=>{if(!saving&&(!dirty()||confirm('Leave without saving your changes?')))dashboard()};
  $('trackerRefresh').onclick=()=>{if(!saving&&(!dirty()||confirm('Discard unsaved changes and refresh?')))together()};
  form.onsubmit=async e=>{
   e.preventDefault();if(saving)return;
   const error=date.validity.badInput?'Choose a complete date.':trackerDateError(date.value);
   if(error){changeStatus(error);date.focus();return}
   if(goal.value.length>250){changeStatus('Your shared goal must be 250 characters or fewer.');return}
   const button=form.querySelector('button'),chosen=date.value,description=goal.value;
   saving=true;button.disabled=true;date.disabled=true;goal.disabled=true;
   try{
    await rpc('ju10_together_save',{p_space:space,p_anniversary:chosen||null,p_goal:description});
    if(v!==screenVersion)return;savedDate=chosen;savedGoal=description;draw();changeStatus('Saved for both of you.',true);
   }catch(e){if(v===screenVersion)changeStatus(e.message==='Invalid details'?'Check the date and shared goal, then try again.':e.message)}
   finally{saving=false;button.disabled=false;date.disabled=false;goal.disabled=false}
  };
  draw();poll=setInterval(draw,60000);
 }catch(e){if(e.code==='SESSION_ENDED'||version!==screenVersion)return;panel('<h1>Together is unavailable</h1><button id="back">Back to chat</button>');status(e.message);$('back').onclick=dashboard}
}
async function chat(){
 const space=state.space,uid=user.id;
 show('', 'chat richchat');
 chatDispose=mountChat11({root:app,rpc:standardRoomRpc(rpc,{space,userId:uid}),space,userId:uid,partner:state.partner,plan:state.plan,owner:state.owner,onLogout:logout,onPlan:planScreen,onTogether:together,onSafety:safetyDialog,onFeedback:feedbackDialog,onAccessLost:dashboard,standardPrivate:true});
}
export function feedbackError(category,rating,message){
 if(!['review','bug','suggestion'].includes(category))return 'Choose a feedback category.';
 if(category==='review'&&rating===null||rating!==null&&(!Number.isInteger(rating)||rating<1||rating>5))return 'Choose a rating from 1 to 5.';
 if(typeof message!=='string'||message.trim().length<5||message.trim().length>1000)return 'Enter 5–1000 characters.';
 return '';
}
function feedbackDialog(){
 if(app.querySelector('.ju-feedback-dialog'))return;
 const d=document.createElement('dialog');d.className='ju-feedback-dialog';d.innerHTML='<div class="dialog-head"><h2>Send feedback</h2><button type="button" class="quiet" data-close-feedback>Close</button></div><p class="muted">Your feedback is private to Orange Pixel operators and linked to your account. Do not include private chat contents or passwords.</p><form><label>Category<select id="feedbackCategory"><option value="review">Review</option><option value="bug">Bug report</option><option value="suggestion">Suggestion</option></select></label><label id="ratingWrap">Rating<select id="feedbackRating"><option value="">Choose rating</option><option value="5">5 · Excellent</option><option value="4">4 · Good</option><option value="3">3 · Okay</option><option value="2">2 · Needs improvement</option><option value="1">1 · Poor</option></select></label><label for="feedbackMessage">Your feedback</label><textarea id="feedbackMessage" rows="4" maxlength="1000" required></textarea><p role="status" class="status" id="feedbackStatus"></p><button class="primary" type="submit">Send feedback</button></form>';
 app.append(d);d.addEventListener('close',()=>d.remove());d.querySelector('[data-close-feedback]').onclick=()=>d.close();const form=d.querySelector('form'),category=d.querySelector('#feedbackCategory'),rating=d.querySelector('#feedbackRating'),message=d.querySelector('#feedbackMessage'),notice=d.querySelector('#feedbackStatus');
 category.onchange=()=>{d.querySelector('#ratingWrap').hidden=category.value!=='review';if(category.value!=='review')rating.value=''};
 form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('button');if(b.disabled)return;const value=rating.value?Number(rating.value):null,err=feedbackError(category.value,value,message.value);if(err){notice.textContent=err;return}b.disabled=true;try{await rpc('ju13_submit_feedback',{p_category:category.value,p_rating:value,p_message:message.value.trim()});form.reset();form.replaceChildren();notice.textContent='';const thanks=document.createElement('p');thanks.textContent='Thank you. Your feedback has been sent to Orange Pixel.';form.append(thanks)}catch(e){if(d.isConnected){notice.textContent=e.message;b.disabled=false}}};
 d.showModal();
}
function safetyDialog(){const d=document.createElement('dialog');d.innerHTML='<div class="dialog-head"><h2>Safety &amp; privacy</h2><button class="quiet" id="dismissSafety">Close</button></div><h3>Chat privacy</h3><p>New messages and media are not end-to-end encrypted. Authorized service operators may access them. Previously encrypted history stays encrypted and requires the original key. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a> · <a href="/security" target="_blank" rel="noopener noreferrer">Security details</a>.</p><p>Closing ends access for both members. Blocking prevents future connections between these account identities. A different account may not be recognized. Reports are stored for operator review.</p><div class="stack"><button id="closeSpace" class="secondary">Close space</button><button id="blockSpace" class="danger">Block partner & close</button><label for="reason">Report partner (5–1000 characters)</label><textarea id="reason" rows="4" maxlength="1000" class="invite-code"></textarea><button id="reportSpace" class="danger">Report, block & close</button></div>';document.body.append(d);d.addEventListener('close',()=>d.remove());d.querySelector('#dismissSafety').onclick=()=>d.close();d.querySelector('#closeSpace').onclick=()=>closeSpace(false,null,d);d.querySelector('#blockSpace').onclick=()=>closeSpace(true,null,d);d.querySelector('#reportSpace').onclick=()=>{const reason=d.querySelector('#reason').value.trim();if(reason.length<5)return alert('Please enter a report reason.');closeSpace(true,reason,d)};d.showModal()}
async function closeSpace(block,reason=null,dialog=null){if(!confirm('Close this space for both people? Server records may be retained.'))return;try{await rpc('ju9_close',{p_block:block,p_reason:reason});dialog?.close();await dashboard()}catch(e){alert(e.message)}}
async function init(){
 void refreshAppearance().catch(()=>{});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!adminRoute())void refreshAppearance().catch(()=>{})});
 show('<div class="center-wrap"><section class="panel session-loading"><img src="just-us-logo.webp" alt="Just Us" width="96"><p role="status">Opening Just Us…</p></section></div>');
 const result=buyerRoute()?new URLSearchParams(location.search).get('google'):null;
 if(result)history.replaceState(null,'','/buyer');
 try{
  const session=await localRequest('/api/session');user=session.user;
  if(user){if(result==='ok'){const st=await rpc('ju10_status');if(st.username&&st.owner){ownerPasswordRecovery();return}}await dashboard();return;}
 }catch(e){signedOutScreen();status(e.message||'Could not connect. Try again.');return}
 signedOutScreen();
 if(result){const messages={ok:'Sign-in session unavailable. Try Google again.',retry:'Google sign-in could not finish. Please try again.',disabled:'Google sign-in is not enabled.',busy:'Sign-in is temporarily rate limited. Wait a few minutes.',paused:'New registration is temporarily unavailable. Existing buyers can sign in.',denied:'Account setup is temporarily unavailable. Existing buyers can still sign in. Please contact support if you believe this is an error.',email:'Google could not confirm ownership of this mailbox. Use a verified Gmail or Workspace account, or contact support.'};status(messages[result]||messages.retry)}
}
if(app)init();
