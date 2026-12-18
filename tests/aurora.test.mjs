import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
test('Aurora CSS follows the previous styles and both logos are local allowed assets',async()=>{
 const [html,server,css]=await Promise.all([read('public/index.html'),read('server/local.mjs'),read('public/aurora.css')]);
 assert.ok(html.indexOf('chat11.css')<html.indexOf('aurora.css'));
 for(const name of ['aurora.css','just-us-logo.webp','orange-pixel.webp'])assert.ok(server.includes("'"+name+"'"));
 for(const name of ['just-us-logo.webp','orange-pixel.webp']){
  const buf=await readFile(new URL('../public/'+name,import.meta.url));
  assert.equal(buf.subarray(0,4).toString(),'RIFF');assert.equal(buf.subarray(8,12).toString(),'WEBP');
  assert.ok(buf.length<50000);
 }
 assert.ok(css.includes('prefers-reduced-motion:reduce'));
 assert.ok(!css.includes('@import'));
});
test('theme preference is shared and portal route remains dedicated',async()=>{
 const [app,chat,html]=await Promise.all([read('public/app.js'),read('public/chat11.js'),read('public/index.html')]);
 assert.ok(html.includes('data-theme="light"'));
 assert.ok(app.includes('justus-chat-theme')&&chat.includes('justus-chat-theme'));
 assert.ok(chat.includes('document.documentElement.dataset.theme'));
 assert.ok(app.includes("pathname==='/admin'"));
 assert.ok(!app.slice(app.indexOf('function landing()'),app.indexOf('async function localRequest')).includes('/admin'));
});
