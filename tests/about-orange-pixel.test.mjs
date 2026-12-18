import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
test('landing includes a brief Orange Pixel description below plans',async()=>{
 const app=await read('public/app.js');
 assert.match(app,/planCards\(\).*id="about-orange-pixel"/);
 assert.match(app,/id="about-orange-title">About Orange Pixel/);
 assert.match(app,/Just Us is a product of Orange Pixel\./);
 assert.doesNotMatch(app,/href="\/about\.html"|Meet Orange Pixel/);
});
test('company introduction is inline only and responsive; privacy still works',async()=>{
 const [server,privacy,css,app]=await Promise.all([read('server/local.mjs'),read('public/privacy.html'),read('public/aurora.css'),read('public/app.js')]);
 await assert.rejects(access(new URL('../public/about.html',import.meta.url)), {code:'ENOENT'});
 assert.doesNotMatch(server,/'about\.html'/);
 assert.doesNotMatch(privacy,/href="\/about\.html"/);
 assert.match(app,/href="\/privacy\.html"/);
 assert.match(css,/max-width:650px\)\{\.about-orange\{[^}]+flex-direction:column/);
});
