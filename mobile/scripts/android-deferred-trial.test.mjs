import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {regularMonthlyOffer,createAndroidTrialUI} from '../src/android-owner-trial.mjs';
import {openStaffInvite,staffInviteText,PLAY_INSTALL,APPLE_INSTALL} from '../src/android-staff-invite.mjs';

const id='manee.store1.monthly';
const phase={amountMicros:9900000000,currency:'KRW',period:'P1M',recurrenceMode:1};
const base={basePlanId:'monthly',offerToken:'base',offerId:null,phases:[phase]};
const free={...base,offerToken:'promo',offerId:'trial60',phases:[{...phase,amountMicros:0},phase]};
const expired={canWrite:false,enforced:true,androidTrial:{active:false,endsAt:'2026-11-30T00:00:00Z',usedPhone:false}};
const live={...expired,canWrite:true,androidTrial:{...expired.androidTrial,active:true}};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function page(){
  const {window}=new JSDOM('<body></body>');
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
  return window.document;
}
function fixture(access=expired) {
  const document=page(), calls=[];
  const state={access,storeId:'s',userId:'u',role:'storeOwner',storeName:'신촌점'};
  state.db={rpc:async()=>({data:state.access,error:state.error})};
  const billing={status:async()=>({ready:true,productId:id}),products:async()=>({products:[{productId:id,offers:[free,base]}]}),
    purchase:async selection=>{calls.push(selection);return {status:'cancelled'};},restore:async()=>({status:'empty'})};
  const ui=createAndroidTrialUI({document,billing,getContext:()=>({...state}),openExisting:()=>calls.push('existing')});
  const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
  return {document,state,ui,button,calls,billing};
}
test('only the single recurring KRW 9,900 base plan qualifies even when Play advertises a second trial',()=>{
  const select=offer=>regularMonthlyOffer([{productId:id,offers:[offer]}],id);
  assert.deepEqual(select(base),{productId:id,offerToken:'base',regularPlan:true});
  for(const wrong of [free,{...base,offerId:'promo'},{...base,basePlanId:'annual'},
    ...[{amountMicros:1000000},{currency:'USD'},{period:'P1Y'},{recurrenceMode:2}].map(p=>({...base,phases:[{...phase,...p}]}))])assert.equal(select(wrong),null);
});
test('active trial starts with no prompt or Play call and the status shows a Korean expiry',async()=>{
  const f=fixture(live);
  await f.ui.checkExpiry();assert.equal(f.document.querySelector('dialog'),null);
  f.ui.open();await settle();assert.match(f.document.body.textContent,/60일 무료체험 중/);assert.match(f.document.body.textContent,/11월 30일/);
  assert.equal(f.button('월 9,900원으로 계속 이용하기').hidden,true);assert.deepEqual(f.calls,[]);
});
test('expiry prompts once; refresh, closing and viewing never start payment; explicit purchase chooses base plan',async()=>{
  const f=fixture();
  await f.ui.checkExpiry();await settle();const buy=f.button('월 9,900원으로 계속 이용하기');
  assert.equal(buy.hidden,false);assert.deepEqual(f.calls,[]);await buy.onclick();
  assert.deepEqual(f.calls,[{productId:id,offerToken:'base',regularPlan:true}]);assert.match(f.document.body.textContent,/결제를 취소/);
  await f.button('닫기').onclick();await f.ui.checkExpiry();assert.equal(f.document.querySelector('dialog'),null);
});
test('checks the account and entitlement again just before payment',async()=>{
  const f=fixture();f.ui.open();await settle();f.state.access={...expired,canWrite:true};
  await f.button('월 9,900원으로 계속 이용하기').onclick();assert.deepEqual(f.calls,[]);
  f.state.storeId='other';await f.button('상태 새로고침').onclick();assert.equal(f.document.querySelector('dialog'),null);
});
test('legacy user keeps the original subscription and restore screen, and read errors never open Play',async()=>{
  const f=fixture({...live,androidTrial:null});f.ui.open();await settle();assert.deepEqual(f.calls,['existing']);
  const e=fixture();e.state.error={code:'offline'};await e.ui.checkExpiry();assert.equal(e.document.querySelector('dialog'),null);
  e.ui.open();await settle();assert.equal(e.button('월 9,900원으로 계속 이용하기').hidden,true);assert.deepEqual(e.calls,[]);
});
test('no extra charge for HQ access, or when a paid, restored or pending account already has entitlement',async()=>{
  const f=fixture({...expired,canWrite:true,hqBenefit:{active:true}});
  f.ui.open();await settle();assert.match(f.document.body.textContent,/본사 제공/);assert.equal(f.button('월 9,900원으로 계속 이용하기').hidden,true);
  const g=fixture();g.billing.status=async()=>({ready:true,productId:id,otherPlatformActive:true});
  g.ui.open();await settle();assert.equal(g.button('월 9,900원으로 계속 이용하기').hidden,true);assert.deepEqual(g.calls,[]);
});
test('first invite is optional and shares the current store code with both real install links after a tap',async()=>{
  const document=page(),messages=[];const context={role:'storeOwner',storeId:'s',storeName:'신촌점',userId:'u'};
  openStaffInvite({document,getContext:()=>context,loadCode:async s=>{assert.equal(s,'s');return 'JOIN7';},share:async text=>messages.push(text)});
  await settle();assert.deepEqual(messages,[]);await document.querySelector('[data-invite-send]').onclick();
  assert.equal(messages.length,1);for(const expected of ['신촌점','JOIN7','직원으로','승인',PLAY_INSTALL,APPLE_INSTALL])assert.ok(messages[0].includes(expected));
  context.storeId='other';await document.querySelector('[data-invite-send]').onclick();assert.equal(messages.length,1);assert.equal(document.querySelector('dialog'),null);
});
test('failed code lookup keeps the send button disabled and manual copy remains available when share fails',async()=>{
  const document=page();let tries=0;
  openStaffInvite({document,getContext:()=>({role:'storeOwner',storeId:'s',userId:'u',storeName:'매장'}),
    loadCode:async()=>{if(tries++===0)throw Error();return 'CODE';},share:async()=>{throw Error();},clipboard:null});
  await settle();const send=document.querySelector('[data-invite-send]');assert.equal(send.disabled,true);
  await document.querySelector('[data-invite-retry]').onclick();assert.equal(send.disabled,false);await send.onclick();
  assert.equal(document.querySelector('textarea').hidden,false);assert.equal(document.querySelector('textarea').value,staffInviteText('매장','CODE'));
});
test('copy feedback leaves the store and its code visible on the invitation', async () => {
  const document = page();
  const context = {role:'storeOwner', storeId:'s', userId:'u', storeName:'신촌점'};
  let copied;
  openStaffInvite({
    document, getContext:() => context, loadCode:async () => 'TEST1234',
    clipboard:{writeText:async text => { copied = text; }}
  });
  await settle();
  await document.querySelector('[data-invite-copy]').onclick();
  assert.equal(copied, staffInviteText('신촌점','TEST1234'));
  assert.equal(document.querySelector('.manee-invite-store').textContent, '신촌점');
  const code = document.querySelector('.manee-invite-code');
  assert.equal(code.textContent, 'TEST1234');
  assert.equal(code.hidden, false);
  assert.equal(document.querySelector('[data-invite-copy-label]').textContent, '복사했어요');
});
