import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync} from 'node:crypto';
import {deliver,createAppleSender} from '../supabase/functions/manee-member-notice-delivery/worker.mjs';
import {createFcmSender} from '../supabase/functions/manee-android-push/fcm.mjs';
const id='adb805dd-3a60-40ea-a0e2-9fbac2617ed2';
const android={id:'job-a',lease:'lease-a',platform:'android',token:'test_token_123456789012345',notice_id:id,title:'매니 본사 공지',body:'게시한 내용'};
const ios={...android,id:'job-i',platform:'ios',token:'0'.repeat(64)};
test('FCM stores the notice ID for a tap and uses the staging package and HQ channel',async()=>{
 const {privateKey:key}=generateKeyPairSync('rsa',{modulusLength:2048});let payload;
 const send=createFcmSender({project:'manee-staging',key,email:'fixture@example.invalid'},async(url,opts)=>{
  if(url.includes('oauth2'))return Response.json({access_token:'fixture',expires_in:3600});
  payload=JSON.parse(opts.body).message;return Response.json({name:'stub-receipt'});
 });
 const tally=await deliver([android],{fcm:send},async({result})=>({data:result==='sent'}));
 assert.equal(tally.sent,1);assert.deepEqual(payload.data,{kind:'hq_notice',noticeId:id,eventId:id});
 assert.equal(payload.android.restricted_package_name,'kr.co.manee.app.staging');assert.equal(payload.android.notification.channel_id,'manee_hq');
 assert.deepEqual(payload.notification,{title:android.title,body:android.body});
});
test('APNs uses the sandbox topic and routes a tap to the original notice',async()=>{
 const {privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});let request;
 const config={key:privateKey.export({format:'pem',type:'pkcs8'}),keyId:'QATEST0001',team:'QATEST0002',topic:'kr.co.manee.app.staging'};
 const sender=createAppleSender(config,async(url,init)=>{request={url,init};return new Response(null,{status:200});});
 assert.equal(await sender(ios),'sent');assert.match(request.url,/api\.sandbox\.push\.apple\.com/);
 assert.equal(JSON.parse(request.init.body).noticeId,id);assert.equal(createAppleSender({...config,topic:'kr.co.manee.app'}),null);
});
test('missing credentials and transient errors do not count as sent, invalid tokens are marked separately',async()=>{
 const receipts=[];const record=async p=>{receipts.push(p);return {data:true};};
 let stats=await deliver([android,ios],{fcm:async()=>({expired:true})},record);
 assert.equal(stats.sent,0);assert.deepEqual(receipts.map(r=>r.result).sort(),['invalid','retry']);
 stats=await deliver([android],{fcm:async()=>({sent:true})},async()=>({data:false}));
 assert.equal(stats.unrecorded,1);assert.equal(stats.sent,0);
});
