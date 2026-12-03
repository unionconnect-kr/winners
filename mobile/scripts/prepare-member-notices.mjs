import {readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const mobile=fileURLToPath(new URL('..',import.meta.url));
const web=resolve(mobile,'www');
const config=readFileSync(resolve(web,'app-config.js'),'utf8');
if(!config.includes('"environment":"staging"')||!config.includes('obpkzecgswnfuyhwvncd'))throw Error('Member notices require staging.');
function once(html,from,to){if(html.split(from).length!==2)throw Error('Member notices build anchor: '+from);return html.replace(from,()=>to);}
let page=readFileSync(resolve(web,'index.html'),'utf8');
// Keep a real test user's push taps in the signed-in app after a cold start.
if(page.includes("sessionStorage.getItem('manee-qa-stage')")){
 page=once(page,"sessionStorage.setItem('manee-qa-stage','1')","localStorage.setItem('manee-qa-stage','1')");
 page=once(page,"sessionStorage.getItem('manee-qa-stage')","localStorage.getItem('manee-qa-stage')");
}
const navigation=readFileSync(resolve(mobile,'src','member-notice-navigation.inc.js'),'utf8');
page=once(page,'  function render(){',navigation+`  window.maneeMemberContext = {
    user:()=>state.authProfile?.user_id || null,
    ready:()=>state.splashDone && !state.loading && !!state.authProfile?.user_id,
    home:()=>!state.supportMemberView && (state.role==='storeOwner'?state.section==='dashboard'&&!state.showAddStoreForm&&!state.showOwnerSalesForm:(state.role==='staff'&&state.staffView==='home')||(state.role==='landing'&&state.landingMode==='auth-account')),
    openDestination:openMemberNoticeDestination,
    popupImages:async(paths)=>{
      const {data,error}=await db.storage.from('manee-hq-popups').createSignedUrls(paths,600);
      if(error||!Array.isArray(data))throw Error('팝업 이미지를 불러오지 못했어요.');
      const urls=Object.fromEntries(data.filter(row=>row.signedUrl&&!row.error).map(row=>[row.path,row.signedUrl]));
      if(paths.some(path=>!urls[path]))throw Error('팝업 이미지를 불러오지 못했어요.');
      return urls;
    },
    deviceStatus:async(data)=>{const result=await db.rpc('staging_notice_device_status',{p_data:data});if(result.error)throw result.error;},
    rpc:async(action,data={})=>{const {data:result,error}=await db.rpc(['feed','open','dismiss_carousel'].includes(action)?'staging_member_notice_content':'staging_member_notices',{p_action:action,p_data:data});if(error)throw Error('회원 공지를 확인하지 못했어요. 다시 시도해 주세요.');return result;}
  };
  function render(){
    queueMicrotask(()=>window.ManeeMemberNotices?.refresh());`);
page=once(page,'window.MANEE_HANDLE_BACK=()=>{',"window.MANEE_HANDLE_BACK=()=>{if(window.ManeeMemberNotices?.back())return true;");
page=once(page,'if(action!=="test")state.pushSubscribed=!!result.subscribed;',`if(action!=="test")state.pushSubscribed=!!result.subscribed;
      if((action==="enable"&&result.subscribed===true)||(action==="disable"&&result.subscribed===false))void window.ManeeMemberNotices?.businessChoice(result.subscribed);`);
page=once(page,"store(key('retry'),!result.subscribed);","if(result.subscribed===true)void window.ManeeMemberNotices?.businessChoice(true);store(key('retry'),!result.subscribed);");
const memberInbox = '<manee-member-inbox></manee-member-inbox>';
const ownerHq = "let html='<div class=\"day-panel\"><h3>매니 본사 공지</h3>';";
page=once(page,ownerHq,ownerHq.replace("</h3>';", "</h3>"+memberInbox+"';"));
const inboxGroup = "'건</span></header>'+content+status+";
page=once(page,inboxGroup,"'건</span></header>'+(id==='hq'?'"+memberInbox+"':'')+content+status+");
page=once(page,"function renderAnnouncementsList(person){\n    let html = ","function renderAnnouncementsList(person){\n    let html = '<h3>매니 본사 공지</h3><manee-member-inbox></manee-member-inbox>'+");
page=once(page,"return html+renderStaffAuthAccount()+'</div>'","return html+renderStaffAuthAccount()+'<details><summary>매니 본사 공지</summary><manee-member-inbox></manee-member-inbox></details></div>'");
page=once(page,'</head>','<link rel="stylesheet" href="member-notices.css"><link rel="stylesheet" href="popup-gallery.css"></head>');
page=once(page,'</body>','<script src="popup-gallery.js"></script><script src="member-notices.js"></script></body>');
writeFileSync(resolve(web,'index.html'),page);
for(const feature of ['member-notices','popup-gallery']){
 for(const ext of ['js','css'])copyFileSync(resolve(mobile,'src',feature+'.'+ext),resolve(web,feature+'.'+ext));
}

const preview=resolve(web,'preview/app.js');
if(existsSync(preview)){
 const demo=readFileSync(preview,'utf8');
 const anchor="return pageHead('알림함')+";
 const entry=`return pageHead('알림함')+'<a class="sub-button" href="../index.html?stage=1">테스트 계정으로 회원 공지 확인</a>'+`;
 writeFileSync(preview,once(demo,anchor,entry));
}
