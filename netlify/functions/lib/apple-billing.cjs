'use strict';
const {SignedDataVerifier,AppStoreServerAPIClient,IntroductoryOfferEligibilitySignatureCreator,Environment}=require('@apple/app-store-server-library');
const root=require('./apple-root.cjs');
const {transactionRecord}=require('./hq-apple-ledger.cjs');
const {appleSigningKey}=require('./apple-signing-key.cjs');
const PRODUCT='manee.store1.monthly',BUNDLE='kr.co.manee.app';
const PRODUCTS=new Set(Array.from({length:10},(_,i)=>`manee.store${i+1}.monthly`));
function configured(env=process.env){return ['APPLE_IAP_KEY_ID','APPLE_IAP_ISSUER_ID','APPLE_IAP_PRIVATE_KEY'].every(k=>!!env[k])&&['Production','Sandbox'].includes(env.APPLE_IAP_ENVIRONMENT);}
function signingPem(env=process.env){
 if(!configured(env))throw Error('billing_not_ready');
 try{return appleSigningKey(env.APPLE_IAP_PRIVATE_KEY).export({format:'pem',type:'pkcs8'});}
 catch{throw Error('billing_signing_key_invalid');}
}
function signingReady(env=process.env){try{signingPem(env);return true;}catch{return false;}}
function apple(env=process.env,selectedEnvironment=env.APPLE_IAP_ENVIRONMENT){
 if(!configured(env))throw Error('billing_not_ready');
 if(!['Production','Sandbox'].includes(selectedEnvironment))throw Error('billing_not_ready');
 const environment=selectedEnvironment=== 'Production'?Environment.PRODUCTION:Environment.SANDBOX;
 return {environment,verifier:new SignedDataVerifier([root],true,environment,BUNDLE,6820833544),
  client:new AppStoreServerAPIClient(signingPem(env),env.APPLE_IAP_KEY_ID,env.APPLE_IAP_ISSUER_ID,BUNDLE,environment)};
}
// The store signs the app transaction even before a first subscription purchase.
async function regularOfferSignature(signed,productId,sandboxOnly=false,env=process.env,purchaseHistory=false) {
 if(productId!==PRODUCT||typeof signed!=='string'||signed.length<1||signed.length>50000)throw Error('invalid_request');
 let proof;
 for(const environment of sandboxOnly?['Sandbox']:['Production','Sandbox']){
  const api=apple(env,environment);
  try { proof=purchaseHistory ? await api.verifier.verifyAndDecodeTransaction(signed) : await api.verifier.verifyAndDecodeAppTransaction(signed); break; }
  catch { /* TestFlight uses the sandbox signature and environment. */ }
 }
 const transactionId=purchaseHistory?proof?.transactionId:proof?.appTransactionId;
 if(proof?.bundleId!==BUNDLE||!/^\d{1,30}$/.test(transactionId||''))throw Error('purchase_mismatch');
 if(purchaseHistory&&!PRODUCTS.has(proof.productId))throw Error('purchase_mismatch');
 const signer=new IntroductoryOfferEligibilitySignatureCreator(signingPem(env),env.APPLE_IAP_KEY_ID,env.APPLE_IAP_ISSUER_ID,BUNDLE);
 return signer.createSignature(productId,false,transactionId);
}
function validateTransaction(t,environment,token,productId=PRODUCT){
 if(!PRODUCTS.has(productId)||t.bundleId!==BUNDLE||t.productId!==productId||t.environment!==environment||t.type!=='Auto-Renewable Subscription'
  ||t.inAppOwnershipType!=='PURCHASED'||t.quantity!==1||!/^\d{1,30}$/.test(t.originalTransactionId||'')
  ||!/^\d{1,30}$/.test(t.transactionId||'')||!Number.isSafeInteger(t.expiresDate)||!Number.isSafeInteger(t.signedDate)
  ||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(t.appAccountToken||'')
  ||(token&&t.appAccountToken.toLowerCase()!==token.toLowerCase()))throw Error('purchase_mismatch');
 return t;
}
// Device JWS establishes identity only. A fresh server lookup decides entitlement,
// so replaying a pre-refund receipt cannot reactivate a refunded subscription.
async function currentRecord(api,originalId,token,productId=PRODUCT,deviceTransaction){
 const response=await api.client.getAllSubscriptionStatuses(originalId);
 if(response.bundleId!==BUNDLE||response.environment!==api.environment)throw Error('purchase_mismatch');
 const candidates=(response.data||[]).flatMap(g=>g.lastTransactions||[]).filter(t=>t.originalTransactionId===originalId);
 if(candidates.length!==1)throw Error('subscription_unavailable');
 const item=candidates[0];
 if(![1,2,3,4,5].includes(item.status))throw Error('subscription_unavailable');
 const t=validateTransaction(await api.verifier.verifyAndDecodeTransaction(item.signedTransactionInfo),api.environment,token,productId);
 if(t.originalTransactionId!==originalId)throw Error('purchase_mismatch');
 let expiry=t.expiresDate;
 if(item.status===4){
  const r=await api.verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo);
  if(r.originalTransactionId!==originalId||r.productId!==productId||r.environment!==api.environment||!Number.isSafeInteger(r.gracePeriodExpiresDate))throw Error('purchase_mismatch');
  expiry=r.gracePeriodExpiresDate;
 }
 let ledger=null;try{ledger=transactionRecord(t);}catch{}
 const record={ledger,productId,environment:api.environment,originalId,transactionId:t.transactionId,
  token:t.appAccountToken.toLowerCase(),status:item.status,expiresAt:new Date(expiry).toISOString(),
  revoked:!!t.revocationDate||item.status===5,signedAt:new Date(t.signedDate).toISOString()};
 // An authenticated device verification can prove a new purchase even if Apple
 // has since renewed it. A refresh or notification carries no such authorization.
 if(deviceTransaction&&!record.revoked&&[1,4].includes(record.status)){
  const purchase=t.transactionReason==='PURCHASE'?t:deviceTransaction;
  if(purchase.transactionReason==='PURCHASE'&&!purchase.revocationDate&&!purchase.isUpgraded
   &&Number.isSafeInteger(purchase.purchaseDate)&&purchase.purchaseDate>0
   &&purchase.purchaseDate<=purchase.signedDate&&purchase.purchaseDate<purchase.expiresDate
   &&purchase.purchaseDate<=t.purchaseDate){
   record.verifiedPurchaseAt=new Date(purchase.purchaseDate).toISOString();
  }
 }
 return record;
}
async function verifyPurchase(api,signed,token,productId=PRODUCT){
 if(typeof signed!=='string'||signed.length>50000)throw Error('invalid_request');
 const t=validateTransaction(await api.verifier.verifyAndDecodeTransaction(signed),api.environment,token,productId);
 return currentRecord(api,t.originalTransactionId,token,productId,t);
}
function entitlement(record,now=Date.now()){
 return {active:record.environment==='Production'&&[1,4].includes(record.status)&&!record.revoked&&Date.parse(record.expiresAt)>now,
  testActive:record.environment==='Sandbox'&&[1,4].includes(record.status)&&!record.revoked&&Date.parse(record.expiresAt)>now,
  environment:record.environment,expiresAt:record.expiresAt,status:record.status};
}
module.exports={PRODUCTS,configured,signingReady,apple,regularOfferSignature,validateTransaction,currentRecord,verifyPurchase,entitlement};
