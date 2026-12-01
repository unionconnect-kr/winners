import { createPrivateKey, sign } from 'node:crypto';
import { Buffer } from 'node:buffer';

export function createAppleSender({key,keyId,team,topic},fetcher=fetch) {
 if(!key || !/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(team) || topic!=='kr.co.manee.app.staging')return null;
 let signingKey;
 try{signingKey=createPrivateKey(key.replace(/\\n/g,'\n'));if(signingKey.asymmetricKeyDetails?.namedCurve!=='prime256v1')return null;}catch{return null;}
 let jwt='',issued=0;
 return async job=>{
  const now=Math.floor(Date.now()/1000);
  if(!jwt || now-issued>=3000) {
   const b64=(v)=>Buffer.from(JSON.stringify(v)).toString('base64url');
   const input=b64({alg:'ES256',kid:keyId})+'.'+b64({iss:team,iat:now});
   jwt=input+'.'+sign('sha256',Buffer.from(input),{key:signingKey,dsaEncoding:'ieee-p1363'}).toString('base64url');issued=now;
  }
  const result=await fetcher('https://api.sandbox.push.apple.com/3/device/'+job.token,{method:'POST',
   headers:{authorization:'bearer '+jwt,'apns-topic':topic,'apns-push-type':'alert','apns-priority':'10','apns-collapse-id':job.notice_id},
   body:JSON.stringify({aps:{alert:{title:job.title,body:job.body},sound:'default'},kind:'hq_notice',noticeId:job.notice_id}),signal:AbortSignal.timeout(7000)});
  if(result.ok)return 'sent';
  const reason=await result.json().catch(()=>({}));
  return result.status===410 || reason.reason==='BadDeviceToken'?'invalid':'retry';
 };
}
export async function deliver(jobs,{fcm,apns},finish) {
 const counts={claimed:jobs.length,sent:0,unrecorded:0};
 for(let start=0;start<jobs.length;start+=5)await Promise.all(jobs.slice(start,start+5).map(async job=>{
  let result='retry';
  try {
   if(job.platform==='android' && fcm) {
    const response=await fcm(job.token,null,{kind:'hq_notice',id:job.notice_id,ttl:3600,title:job.title,message:job.body});
    result=response.sent?'sent':response.expired?'invalid':'retry';
   } else if(job.platform==='ios' && apns) result=await apns(job);
  }catch{}
  const receipt=await finish({id:job.id,lease:job.lease,result,...(result==='invalid'?{token:job.token}:{})});
  if(receipt.error || receipt.data!==true)counts.unrecorded++;else if(result==='sent')counts.sent++;
 }));
 return counts;
}
