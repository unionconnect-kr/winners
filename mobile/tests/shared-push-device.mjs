import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// Execute the exact 1.77 controller carried in this release's verified native bridge.
const source=readFileSync(process.argv[2]||new URL('../www/native.js',import.meta.url),'utf8');
const start=source.indexOf('function Te({push:');
const stop=source.indexOf('B();function It(',start);
assert.ok(start>=0&&stop>start);
const controller=runInNewContext(source.slice(start,stop)+';Te',{AbortSignal,setTimeout,clearTimeout});
const project=source.match(/ye=Te\(\{push:K,getContext:\(\)=>j\(\),projectId:"([^"]+)"/)?.[1];

test('turning off store notifications preserves the HQ token; signing out clears the device',async()=>{
  assert.equal(project,'manee-staging');
  const userId='owner-qa',storeId='store-qa', calls=[], listeners=new Map(), local=new Map();
  let unregisters=0,clears=0;
  const ctx={userId,storeId,role:'storeOwner',db:{
    auth:{getSession:async()=>({data:{session:{user:{id:userId}}}})},
    functions:{invoke:async(name,{body})=>{assert.equal(body.projectId,project);return {data:{ready:true,projectId:project}};}},
    rpc:async(name,args)=>{calls.push(args.p_enabled);return {data:true};}
  }};
  const push={checkPermissions:async()=>({receive:'granted'}),createChannel:async()=>{},
    addListener:async(name,fn)=>{listeners.set(name,fn);return {remove(){listeners.delete(name);}};},
    register:async()=>listeners.get('registration')({value:'fixture_token_0123456789'}),
    unregister:async()=>{unregisters++;},removeAllDeliveredNotifications:async()=>{clears++;}};
  const store={getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
  const client=controller({push,getContext:()=>ctx,projectId:project,storage:store});
  assert.equal((await client.action('enable')).subscribed,true);
  assert.equal((await client.action('disable')).subscribed,false);
  assert.deepEqual(calls,[true,false]);
  assert.equal(unregisters,0);assert.equal(clears,0);
  await client.prepareLogout();assert.equal(unregisters,1);assert.equal(clears,1);
});
