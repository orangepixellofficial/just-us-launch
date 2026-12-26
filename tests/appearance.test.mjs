import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validAppearance,memoryAppearance} from '../server/appearance.mjs';
test('appearance is a fixed allowlist, starts in Original and is reversible',()=>{
 const store=memoryAppearance();
 assert.equal(store.get(),'classic');
 assert.equal(store.set('christmas'),'christmas');
 for(const value of [undefined,null,{},['classic'],'Christmas','<script>','dark','pink']){
  assert.equal(validAppearance(value),false);
  assert.throws(()=>store.set(value));
  assert.equal(store.get(),'christmas');
 }
 assert.equal(store.set('classic'),'classic');
 assert.equal(memoryAppearance().get(),'classic');
});
test('seasonal variables are scoped to opt-in appearance and keep independent dark mode',()=>{
 const css=readFileSync(new URL('../public/seasonal.css',import.meta.url),'utf8');
 assert.match(css,/:root\[data-appearance="christmas"\]\s*\{/);
 assert.match(css,/:root\[data-appearance="christmas"\]\[data-theme="dark"\]\s*\{/);
 assert.match(css,/\.seasonal-greeting\{display:none\}/);
 assert.doesNotMatch(css,/:root\s*\{/);
 const contrast=(a,b)=>{
  const lum=h=>[0,2,4].map((i)=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
  const [high,low]=[lum(a),lum(b)].sort((x,y)=>y-x);
  return (high+.05)/(low+.05)
 };
 for(const [text,background] of [['172d27','f8f4ea'],['58655c','fffdf7'],['765427','f8f4ea'],['fffdf1','1e513f'],['15372a','d9e8d9'],['f5f1e5','10251f'],['b8c9bc','183029'],['f1cf88','10251f'],['112f25','e9ca89'],['fff9e9','305743']])assert.ok(contrast(text,background)>=4.5,text+' on '+background);
});
