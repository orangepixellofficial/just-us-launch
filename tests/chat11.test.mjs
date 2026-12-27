import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dayKey,mimeAllowed} from '../public/chat11.js';
const sql=readFileSync(new URL('../database/12-full-trial-chat.sql',import.meta.url),'utf8');
test('day key retains local date',()=>assert.equal(dayKey(new Date(2026,11,18,23,59)), '2026-12-18'));
test('media decoding rejects executable MIME types',()=>{for(const x of ['image/jpeg','audio/webm','audio/mp4'])assert.ok(mimeAllowed(x));for(const x of ['image/svg+xml','text/html','application/javascript','application/octet-stream'])assert.equal(mimeAllowed(x),false)});
test('migration is transactional and preserves current authentication',()=>{assert.match(sql,/\bbegin;/i);assert.match(sql,/commit;\s*$/i);assert.match(sql,/grant execute on function public\.ju10_status\(\) to authenticated/);assert.doesNotMatch(sql,/drop table|delete from public\.ju10_logins/i)});
test('full trial takes precedence over Basic grant',()=>{assert.match(sql,/g\.trial_until>now\(\) or \(g\.paid_until>now\(\) and g\.paid_plan='premium'\)/);assert.match(sql,/case when g\.trial_until>now\(\) then 'trial'/)});
test('new tables have closed client access; RPCs granted explicitly',()=>{assert.match(sql,/enable row level security/);assert.match(sql,/revoke all on table public\.%I from public,anon,authenticated/);assert.match(sql,/revoke all on function .* from public,anon,authenticated,service_role/);assert.match(sql,/grant execute on function public\.ju11_sync\(uuid,bigint\)/);});

test('outline chat icons are local, static SVG with inherited color',async()=>{
 const {iconMarkup}=await import('../public/chat11.js');
 const source=readFileSync(new URL('../public/chat11.js',import.meta.url),'utf8');
 const names=['heart','phone','video','photo','send','mic','micOff','videoOff','bell','habits','history','shield','plan','logout','edit','trash','close','refresh','check','checks','volume','hangup','plus'];
 for(const name of names){
  const svg=iconMarkup(name);
  assert.match(svg,/^<svg .*viewBox="0 0 24 24"/);
  assert.match(svg,/stroke="currentColor"/);
  assert.match(svg,/aria-hidden="true"/);
  assert.doesNotMatch(svg,/<script|<image|href=|onload=/i);
 }
 assert.throws(()=>iconMarkup('constructor'),/Unknown icon/);
 assert.throws(()=>iconMarkup('<script>'),/Unknown icon/);
 assert.match(source,/node\.setAttribute\('aria-label',label\)/);
});

test('restored notes and theme controls have local routes and accessible icons',async()=>{
 const {iconMarkup}=await import('../public/chat11.js');
 for(const icon of ['book','moon','sun','chat'])assert.match(iconMarkup(icon),/<svg/);
 const ui=readFileSync(new URL('../public/chat11.js',import.meta.url),'utf8');
 assert.match(ui,/notesFrame\.src='\/study.html'/);
 assert.match(ui,/Return to conversation or call/);
 assert.match(ui,/root\.classList\.toggle\('ju-dark',dark\)/);
 for(const key of ['ray-optics','integrals']){
  const pdf=readFileSync(new URL('../public/library/'+key+'.pdf',import.meta.url));
  assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  for(let i=1;i<=17;i++){
   const png=readFileSync(new URL('../public/library/'+key+'-'+String(i).padStart(2,'0')+'.png',import.meta.url));assert.equal(png.subarray(1,4).toString(),'PNG');
  }
 }
});

test('single notes toggle preserves chat and call state without marking unseen messages read',()=>{
 const ui=readFileSync(new URL('../public/chat11.js',import.meta.url),'utf8');
 assert.match(ui,/notesOpen=!notesOpen/);
 assert.match(ui,/!notesOpen&&!document.hidden/);
 assert.match(ui,/Microphone on/);
 assert.match(ui,/Camera on/);
 assert.match(ui,/node.inert=true/);
 assert.doesNotMatch(ui,/addNav\('book','Study notes'/);
});

test('chat feed has no standard privacy banner but privacy and safety disclosure remains accessible',()=>{
 const ui=readFileSync(new URL('../public/chat11.js',import.meta.url),'utf8');
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.doesNotMatch(ui,/standard-notice|Private chat · New messages and media/);
 assert.match(ui,/addNav\('shield','Safety & privacy',onSafety\)/);
 const safety=app.split('function safetyDialog()')[1].split('async function closeSpace')[0];
 assert.match(safety,/New messages and media are not end-to-end encrypted/);
 assert.match(safety,/Authorized service operators may access them/);
 assert.match(safety,/href="\/privacy"/);
 assert.match(safety,/href="\/security"/);
 assert.match(safety,/Report, block & close/);
});
