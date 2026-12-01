import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { firebaseCredentials, createFcmSender } from '../manee-android-push/fcm.mjs';
import { createAppleSender, deliver } from './worker.mjs';

const env=(name:string)=>Deno.env.get(name) || '';
const url=env('SUPABASE_URL');
const stage=url==='https://obpkzecgswnfuyhwvncd.supabase.co';
const credentials=firebaseCredentials(env('MANEE_ANDROID_FCM_SERVICE_ACCOUNT'));
const fcm=stage && credentials?.project==='manee-staging' ? createFcmSender(credentials) : null;
const apns=stage ? createAppleSender({key:env('MANEE_STAGE_APNS_PRIVATE_KEY'), keyId:env('MANEE_STAGE_APNS_KEY_ID'),
 team:env('MANEE_STAGE_APNS_TEAM_ID'),topic:env('MANEE_STAGE_APNS_TOPIC')}) : null;
Deno.serve(async request=>{
 if(!stage)return Response.json({error:'wrong_environment'},{status:503});
 if(request.method==='GET')return Response.json({environment:'staging',android:!!fcm,ios:!!apns});
 if(request.method!=='POST')return new Response(null,{status:405});
 const secret=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization')||'')?.[1];
 if(!secret)return new Response(null,{status:401});
 const client=createClient(url,env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
 const rpc=(action:string,payload:object)=>client.rpc('staging_dispatch_member_notices',{p_secret:secret,p_action:action,p_data:payload});
 try{
  const claimed=await rpc('claim',{});
  if(claimed.error)return new Response(null,{status:claimed.error.code==='42501'?403:503});
  const totals=await deliver(claimed.data,{fcm,apns},(payload:object)=>rpc('finish',payload));
  return Response.json(totals,{status:totals.unrecorded?503:200});
 }catch{return Response.json({error:'unavailable'},{status:503});}
});
