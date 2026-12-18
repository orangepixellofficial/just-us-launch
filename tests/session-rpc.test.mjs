import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpc} from '../public/chat11.js';
const session=(token='old',id='test-user')=>({access_token:token,user:{id}});
const json=(data,status=200)=>Response.json(data,{status});
function setup(responses,{initial=session(),refresh=session('new')}={}){
 let current=initial,refreshCount=0;const calls=[];
 const auth={getSession:async()=>({data:{session:current}}),refreshSession:async()=>{refreshCount++;current=refresh;return{data:{session:current}}}};
 const rpc=createSessionRpc({auth,base:'https://example.supabase.co',key:'sb_publishable_test',getUserId:()=> 'test-user',fetcher:async(url,opts)=>{calls.push({url,opts});return responses.shift()}});
 return{rpc,calls,count:()=>refreshCount};
}
test('sync uses explicit current user bearer and retries once after permission failure',async()=>{
 const {rpc,calls,count}=setup([json({code:'42501',message:'permission denied for function ju11_sync'},403),json({access:true})]);
 assert.deepEqual(await rpc('ju11_sync',{p_space:'id'}),{access:true});assert.equal(count(),1);assert.equal(calls.length,2);
 assert.equal(calls[0].opts.headers.Authorization,'Bearer old');assert.equal(calls[1].opts.headers.Authorization,'Bearer new');assert.equal(calls[1].opts.headers.apikey,'sb_publishable_test');
});
test('mutations are not replayed even when authorization fails',async()=>{
 const {rpc,calls,count}=setup([json({code:'42501',message:'permission denied for function ju11_react'},403)]);
 await assert.rejects(rpc('ju11_react'),/permission denied/);assert.equal(count(),0);assert.equal(calls.length,1);
});
test('missing or different logged-in account is never sent anonymous or foreign RPC',async()=>{
 for(const initial of [null,session('foreign','other-user')]){
  const {rpc,calls}=setup([],{initial});await assert.rejects(rpc('ju11_sync'),/session has ended or changed/);assert.equal(calls.length,0);
 }
});
test('repeated failure cannot trigger unbounded refreshes',async()=>{
 const fail=()=>json({code:'42501',message:'permission denied for function ju11_sync'},403);
 const {rpc,calls,count}=setup([fail(),fail(),fail()]);await assert.rejects(rpc('ju11_sync'),/permission denied/);
 await assert.rejects(rpc('ju11_sync'),/authorization still failing/);assert.equal(count(),1);assert.equal(calls.length,3);
});
test('successful sync does not refresh session unnecessarily',async()=>{
 const {rpc,count,calls}=setup([json({access:true})]);await rpc('ju11_sync');assert.equal(count(),0);assert.equal(calls.length,1);
});
