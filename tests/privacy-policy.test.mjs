import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
test('public privacy policy is linked from landing, footer and account consent',async()=>{
 const [app,html]=await Promise.all([read('public/app.js'),read('public/index.html')]);
 assert.match(app,/const privacyLink='<a class="privacy-link" href="\/privacy\.html">Privacy Policy<\/a>'/);
 assert.match(app,/class="landing-privacy">.*privacyLink/);
 assert.match(app,/class="foot-legal">.*legal/);
 assert.match(app,/id="privacyAgree" required> I have read the Privacy Policy/);
 assert.match(app,/href="\/privacy\.html" target="_blank" rel="noopener noreferrer"/);
 assert.doesNotMatch(html,/<dialog id="privacy">/);
 assert.match(html,/<dialog id="terms"(?:\s[^>]*)?>/);
});
test('policy is readable without login, has working section anchors and states actual limitations',async()=>{
 const [policy,server]=await Promise.all([read('public/privacy.html'),read('server/local.mjs')]);
 assert.match(server,/\['\/privacy','privacy\.html'\]/);
 assert.match(server,/'privacy\.html'/);
 assert.match(policy,/<h1>Privacy Policy<\/h1>/);
 assert.match(policy,/not end-to-end encrypted/);
 assert.match(policy,/does not automatically erase/);
 assert.match(policy,/Send feedback/);
 assert.match(policy,/dedicated public support email/);
 assert.doesNotMatch(policy,/supabase-js|src="app\.js"|mailto:/);
 const ids=new Set([...policy.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
 for(const m of policy.matchAll(/href="#([^"]+)"/g))assert.ok(ids.has(m[1]),m[1]);
 assert.match(policy,/href="\/">Back to home/);
});
test('privacy layout follows responsive shared theme',async()=>{
 const css=await read('public/aurora.css');
 assert.match(css,/\.privacy-content\{[^}]+overflow-wrap:anywhere/);
 assert.match(css,/max-width:760px\)\{\.privacy-main/);
 assert.match(css,/\.privacy-page\{background:var\(--bg\);color:var\(--ink\)/);
});
