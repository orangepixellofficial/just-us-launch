import test from 'node:test';
import assert from 'node:assert/strict';
import {createCallClock,createCallSignalQueue} from '../public/chat11.js';
test('connected call starts at zero despite wall clock skew and retains duration on reconnect',()=>{
 let mono=12345678;
 const clock=createCallClock({clock:()=>mono});
 assert.equal(clock.read(),'');
 clock.start();assert.equal(clock.read(),'00:00');
 mono+=17000;clock.start();assert.equal(clock.read(),'00:17');
 mono+=3600000;assert.equal(clock.read(),'1:00:17');
 clock.reset();assert.equal(clock.read(),'');clock.start();assert.equal(clock.read(),'00:00');
});
test('a burst of ICE signals is serialized and ordered',async()=>{
 let active=0,max=0;const order=[];
 const q=createCallSignalQueue({send:async(id,kind,payload)=>{
  active++;max=Math.max(max,active);await Promise.resolve();order.push(payload.n);active--;
 }});
 await Promise.all(Array.from({length:24},(_,n)=>q.enqueue('call','ice',{n})));
 assert.equal(max,1);assert.deepEqual(order,Array.from({length:24},(_,n)=>n));
});
test('operation limits back off, but unknown network results are not replayed',async()=>{
 let count=0;const delays=[];
 const q=createCallSignalQueue({send:async()=>{count++;if(count<3)throw Object.assign(Error('limit'),{code:'OP_RATE_LIMITED'})},wait:async ms=>delays.push(ms)});
 assert.equal(await q.enqueue('call','offer',{}),true);assert.deepEqual(delays,[1000,2000]);assert.equal(count,3);
 let uncertain=0;
 const q2=createCallSignalQueue({send:async()=>{uncertain++;throw Error('Connection lost')}});
 await assert.rejects(q2.enqueue('call','answer',{}),/Connection lost/);assert.equal(uncertain,1);
});
test('end call cancels pending signals and permits a separate new call',async()=>{
 let unblock;const sent=[];
 const q=createCallSignalQueue({send:async(id,kind,payload)=>{sent.push(id+kind);if(id==='old')await new Promise(r=>unblock=r)}});
 const a=q.enqueue('old','ice',{}),b=q.enqueue('old','answer',{});
 await Promise.resolve();q.reset();assert.equal(await q.enqueue('new','offer',{}),true);
 unblock();assert.equal(await a,false);assert.equal(await b,false);assert.deepEqual(sent,['oldice','newoffer']);
});
