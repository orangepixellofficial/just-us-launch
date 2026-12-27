import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {iconMarkup} from '../public/chat11.js';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const luminance=hex=>{
 const values=hex.match(/[\da-f]{2}/gi).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return values[0]*.2126+values[1]*.7152+values[2]*.0722;
};
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
test('white and lemon palette supplies readable text and primary actions in both themes',async()=>{
 const css=await read('public/aurora.css');
 const light=css.match(/:root\s*\{([^}]+)\}/)[1],dark=css.match(/:root\[data-theme=dark\]\s*\{([^}]+)\}/)[1];
 for(const palette of [light,dark]){
  const c=Object.fromEntries([...palette.matchAll(/--([\w-]+):(#(?:[\da-f]{6})(?![\da-f]))/gi)].map(x=>[x[1],x[2]]));
  for(const [fg,bg] of [['ink','bg'],['muted','paper'],['accent-text','paper'],['on-primary','brand-gradient'],['mine-ink','mine'],['error','paper']]){
   assert.ok(contrast(c[fg],c[bg])>=4.5,fg+' on '+bg+' contrast '+contrast(c[fg],c[bg]));
  }
  assert.notEqual(c['brand-gradient'],undefined);
 }
 assert.ok(!css.includes('#7928f5')&&!css.includes('#f72585'));
});
test('mobile and tablet tools keep icon labels accessible, and compact icon art is available',async()=>{
 const [css,chat,app]=await Promise.all([read('public/aurora.css'),read('public/chat11.js'),read('public/app.js')]);
 assert.match(css,/min-width:760px\) and \(max-width:1050px\)/);
 assert.match(css,/grid-template-columns:72px minmax\(0,1fr\)/);
 assert.match(css,/\.ju-nav>button \.ju-icon-label\{display:none\}/);
 assert.match(css,/flex:1 0 40px;width:auto;min-width:40px;height:44px/);
 assert.ok(chat.includes("node.setAttribute('aria-label',label)"));
 assert.ok(chat.includes("node.title=label"));
 for(const icon of ['habits','heart','history','bell','plan','shield','chat','logout','activity','users','document','lock']){
  assert.ok(iconMarkup(icon).startsWith('<svg'));
 }
 for(const id of ['admActivity','admAccounts','admReports','admFeedback','admAudit','admPrivacy','admLogout']){
  assert.match(app,new RegExp('id="'+id+'" aria-label="[^"]+" title="[^"]+"'));
 }
});
test('welcome CTAs remain functional and light theme is the default', async()=>{
 const [html,app,chat,css]=await Promise.all([read('public/index.html'),read('public/app.js'),read('public/chat11.js'),read('public/aurora.css')]);
 assert.match(html,/data-theme="light"/);
 assert.match(html,/theme-color" content="#FFFFFF"/);
 assert.match(app,/\$\('navLogin'\)\.onclick=\$\('heroLogin'\)\.onclick=chatLogin/);
 assert.match(app,/\$\('getStarted'\)\.onclick=\(\)=>location.assign\('\/buyer'\)/);
 assert.match(app,/\$\('goPlans'\)\.onclick/);
 assert.match(app,/\$\('partnerStart'\)\.onclick=chatLogin/);
 assert.match(chat,/let dark=false/);
 assert.match(css,/--brand-gradient:#ffe54c/);
 assert.match(css,/\.ju-calloverlay\{background:#121212/);
});
test('real elapsed call display handles invalid, minute and hour values',async()=>{
 const {formatCallElapsed}=await import('../public/chat11.js');
 const start='2026-12-18T00:00:00Z',base=Date.parse(start);
 assert.equal(formatCallElapsed(start,base+268000),'04:28');
 assert.equal(formatCallElapsed(start,base+3661000),'1:01:01');
 assert.equal(formatCallElapsed(start,base),'00:00');
 assert.equal(formatCallElapsed(start,base-1000),'');
 assert.equal(formatCallElapsed(null,base),'');
 const code=await read('public/chat11.js');
 assert.match(code,/callClock\.read\(\)/);
 assert.match(code,/connectionState==='connected'\)callClock\.start\(\)/);
 assert.match(code,/clearInterval\(callClockTimer\)/);
});
