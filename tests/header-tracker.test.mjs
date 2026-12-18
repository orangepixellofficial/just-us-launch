import test from 'node:test';
import assert from 'node:assert/strict';
import {createTogetherCounter} from '../public/chat11.js';

test('header counts calendar days locally across midnight, with no extra read',async()=>{
 let now=Date.parse('2026-12-18T23:59:59Z'),calls=0,last=null;
 const h=createTogetherCounter({clock:()=>now,load:async()=>{calls++;return {anniversary:'2024-11-10'}},paint:v=>last=v});
 h.setActive(true);await h.refresh();assert.equal(last,768);assert.equal(calls,1);
 now+=2000;h.tick();await h.refresh();assert.equal(last,769);assert.equal(calls,1);
});
test('partner changes are picked up after 60 seconds and cleared when date removed',async()=>{
 let now=Date.parse('2026-12-18T00:00:00Z'),date='2024-11-10',calls=0,last=null;
 const h=createTogetherCounter({clock:()=>now,load:async()=>{calls++;return {anniversary:date}},paint:v=>last=v});
 await h.refresh();assert.equal(calls,0);h.setActive(true);await h.refresh();assert.equal(last,768);
 date='2026-12-17';now+=60000;await h.refresh();assert.equal(last,1);
 date='';now+=60000;await h.refresh();assert.equal(last,null);
});
test('tracker errors preserve last count and back off without rejecting chat sync',async()=>{
 let now=Date.parse('2026-12-18T00:00:00Z'),calls=0,last=null;
 const h=createTogetherCounter({clock:()=>now,load:async()=>{calls++;if(calls===2)throw Error('network');return {anniversary:'2024-11-10'}},paint:v=>last=v});
 h.setActive(true);await h.refresh();now+=60000;await h.refresh();assert.equal(last,768);now+=60000;await h.refresh();assert.equal(calls,2);
 now+=60000;await h.refresh();assert.equal(calls,3);h.setActive(false);assert.equal(last,null);await h.refresh();assert.equal(calls,3);
});
test('late tracker response cannot display a revoked or disposed tracker',async()=>{
 let resolve,last=null,calls=0;const h=createTogetherCounter({load:()=>{calls++;return new Promise(r=>resolve=r)},paint:v=>last=v});
 h.setActive(true);const pending=h.refresh();await h.refresh();assert.equal(calls,1);h.setActive(false);resolve({anniversary:'2024-11-10'});await pending;assert.equal(last,null);
 h.setActive(true);const pending2=h.refresh();h.dispose();resolve({anniversary:'2024-11-10'});await pending2;assert.equal(last,null);
});
