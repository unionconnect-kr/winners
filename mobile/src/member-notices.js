(()=>{
 'use strict';
 if(window.MANEE_CONFIG?.projectRef!=='obpkzecgswnfuyhwvncd'||window.MANEE_CONFIG.environment!=='staging')return;
 const ctx=()=>window.maneeMemberContext, id=()=>ctx()?.user(), same=user=>!!user&&id()===user;
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const btn=(text,fn,cls)=>{const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;};
 const stamp=v=>new Date(v).toLocaleDateString('ko-KR',{month:'long',day:'numeric',timeZone:'Asia/Seoul'});
 const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 let owner=null,data=null,at=0,flight=null,dialog=null,shown=null,pendingTap=null,nativeCheck=null;
 const cap=window.Capacitor,platform=cap?.getPlatform?.(),push=cap?.Plugins?.PushNotifications;
 const native=push&&['android','ios'].includes(platform);
 let enabled=false,working=false,deviceError='',subscriptionEpoch=0;
 let detailSequence=0,openingLink=false;
 let lastSample=0,sampleQueue=Promise.resolve(),dismissCurrent=null,activePopup=null;
 async function readPermission(){
  try{
   const result=platform==='android'&&window.MANEE_NATIVE?.notificationPermission
    ?await window.MANEE_NATIVE.notificationPermission():(await push.checkPermissions()).receive;
   if(result==='prompt-with-rationale')return 'prompt';
   return ['granted','denied','prompt'].includes(result)?result:'unknown';
  }catch{return 'unknown';}
 }
 function sample(user,choice={},force=false){
  if(!native||!same(user)||!ctx()?.deviceStatus)return;
  if(!force&&Date.now()-lastSample<600000)return;
  lastSample=Date.now();
  sampleQueue=sampleQueue.then(async()=>{
   if(!same(user))return;
   const permission=await readPermission();if(!same(user))return;
   await ctx().deviceStatus({platform,permission,expected_user:user,...choice});
  }).catch(()=>{if(same(user))lastSample=0;});
  return sampleQueue;
 }
 function repaint(){document.querySelectorAll('manee-member-inbox').forEach(n=>n.draw?.());}
 function endDialog(){
  dismissCurrent=null;activePopup=null;
  if(dialog){const old=dialog;dialog=null;if(old.open)old.close();old.remove();document.documentElement.classList.remove('mn-lock');}
 }
 function back(){if(!dialog?.open)return false;if(dismissCurrent)void dismissCurrent();else endDialog();return true;}
 function dialogView(title,body,popup=false){
  endDialog();const d=node('dialog',null,'mn-dialog'+(popup?' mn-popup':''));const h=node('h2',title);
  h.id='mn-dialog-title';d.setAttribute('aria-labelledby',h.id);d.append(node('small','매니 본사 공지'),h,node('p',body));
  const actions=node('div',null,'mn-actions'),error=node('p',null,'mn-error');error.setAttribute('role','status');d.append(actions,error);
  document.body.append(d);dialog=d;d.showModal();document.documentElement.classList.add('mn-lock');
  d.addEventListener('cancel',e=>{e.preventDefault();back();});return {d,actions,error};
 }
 async function details(nid,user,showError=true){
  const sequence=++detailSequence,live=()=>same(user)&&sequence===detailSequence;
  openingLink=true;let opened=false;
  try{
   const row=await ctx().rpc('open',{id:nid});if(!live())return;opened=true;
   let failure='';
   if(row.destination&&row.destination.type!=='message'){
    try{await ctx().openDestination(row.destination,live);if(!live())return;endDialog();shown=row.id;at=0;return;}
    catch(e){if(!live())return;failure=e.message;}
   }
   const {d,actions,error}=dialogView(row.title,row.body);
   if(failure){error.textContent=failure;actions.append(btn('연결 화면 다시 열기',()=>details(nid,user),'mn-primary'));}
   else if(row.related_id)actions.append(btn('연결된 공고 보기',async()=>{try{await window.maneeShowLinkedNotice(row.related_id,()=>same(user)&&dialog===d);if(dialog===d)endDialog();}catch(e){error.textContent=e.message;}},'mn-primary'));
   actions.append(btn('닫기',endDialog));shown=row.id;at=0;
  }catch(e){if(live()&&showError){const {actions}=dialogView('공지 확인',e.message);actions.append(btn('다시 시도',()=>details(nid,user)),btn('닫기',endDialog));}}
  finally{if(live()){
   if(opened){
    const now=new Date().toISOString(),rows=[...(data?.items||[]),...Array.from(document.querySelectorAll('manee-member-inbox')).flatMap(n=>n.extra||[])];
    if(rows.some(r=>r.id===nid&&!r.read_at)&&data)data.unread=Math.max(0,(data.unread||0)-1);
    rows.filter(r=>r.id===nid).forEach(r=>r.read_at||=now);at=0;
   }
   openingLink=false;repaint();
  }}
 }
 function popupFor(feed){
  if(feed?.carousel?.slides?.length)return {id:'carousel-'+feed.carousel.key,carousel:feed.carousel};
  return feed?.popup;
 }
 function showImages(row,user){
  shown=row.id;
  const {d,actions,error}=dialogView('매니 소식','',true);
  d.classList.add('mn-image-popup');d.querySelector('small').remove();d.querySelector('p').remove();
  const gallery=node('manee-popup-gallery'),waiting=node('p','이미지를 불러오는 중이에요.','mn-loading');
  d.insertBefore(gallery,actions);d.insertBefore(waiting,actions);
  const live=()=>same(user)&&dialog===d;let saving=false;
  async function close(){
   if(saving)return;saving=true;
   try{await ctx().rpc('dismiss_carousel',{key:row.carousel.key});if(live()){if(data?.carousel?.key===row.carousel.key)data.carousel=null;endDialog();}}
   catch{if(live()){endDialog();}}finally{saving=false;}
  }
  gallery.onActivate=async slide=>{
   if(saving||!live())return;saving=true;error.textContent='';
   try{
    await ctx().openDestination(slide.destination,live);if(!live())return;
    if(data?.carousel?.key===row.carousel.key)data.carousel=null;endDialog();
    if(same(user))void ctx().rpc('dismiss_carousel',{key:row.carousel.key}).catch(()=>{});
   }catch(e){if(live())error.textContent=e.message;}finally{saving=false;}
  };
  activePopup=row.id;dismissCurrent=close;actions.append(btn('닫기',close));
  async function load(){
   try{
    waiting.textContent='이미지를 불러오는 중이에요.';const urls=await ctx().popupImages(row.carousel.slides.map(s=>s.path));
    if(!live())return;waiting.remove();gallery.setSlides(row.carousel.slides.map(s=>({...s,url:urls[s.path]})));
   }catch{if(live()){waiting.replaceChildren(node('span','이미지를 불러오지 못했어요. '),btn('다시 시도',load));}}
  }
  void load();
 }
 function showPopup(row,user){
  if(openingLink||!row||shown===row.id||dialog?.open||!ctx()?.home()||document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]'))return;
  if(row.carousel){showImages(row,user);return;}
  shown=row.id;const {d,actions,error}=dialogView(row.title,row.body,true);let saving=false;
  const close=async()=>{if(saving)return;saving=true;try{await ctx().rpc('dismiss',{id:row.id});if(!same(user))return;if(dialog===d)endDialog();if(data?.popup?.id===row.id)data.popup=null;}
   catch(e){if(same(user))error.textContent=e.message;}finally{saving=false;}};
  activePopup=row.id;dismissCurrent=close;actions.append(btn('닫기',close),btn('자세히 보기',()=>details(row.id,user),'mn-primary'));
 }
 async function refresh(force=false){
  const user=id();
  if(owner!==user){owner=user;data=null;at=0;flight=null;shown=null;enabled=false;deviceError='';working=false;nativeCheck=null;lastSample=0;detailSequence++;openingLink=false;subscriptionEpoch++;endDialog();repaint();}
  if(!user||!ctx()?.ready()||document.hidden)return;
  void sample(user);
  if(native&&!nativeCheck){nativeCheck=syncDevice(user).catch(()=>{if(same(user))nativeCheck=null;});}
  if(pendingTap){const tapped=pendingTap;pendingTap=null;await details(tapped,user,true);return;}
  if(!force&&data&&Date.now()-at<30000){showPopup(popupFor(data),user);return;}
  if(flight)return flight;
  const request=ctx().rpc('feed').then(next=>{if(!same(user))return;if(activePopup&&popupFor(next)?.id!==activePopup){endDialog();shown=null;}data=next;at=Date.now();repaint();showPopup(popupFor(next),user);})
   .catch(()=>{if(same(user))document.querySelectorAll('manee-member-inbox').forEach(n=>n.failed?.());})
   .finally(()=>{if(flight===request)flight=null;});flight=request;return request;
 }
 async function syncDevice(user){
  const on=await ctx().rpc('device',{platform});if(!same(user))return;
  enabled=on;repaint();if(!on)return;
  const permission=await readPermission();if(!same(user))return;
  if(permission==='granted'){await register(user);return;}
  if(permission==='unknown')return;
  await ctx().rpc('unregister',{platform});if(same(user)){enabled=false;repaint();}
 }
 async function register(user){
  const epoch=subscriptionEpoch;let accept,fail,timer;const handles=[];
  const registered=new Promise((yes,no)=>{accept=yes;fail=no;});registered.catch(()=>{});
  try{
   handles.push(await push.addListener('registration',t=>accept(t.value)));
   handles.push(await push.addListener('registrationError',()=>fail(Error('기기 등록에 실패했어요.'))));
   if(platform==='android')await push.createChannel({id:'manee_hq',name:'매니 본사 공지',importance:4,visibility:0});
   timer=setTimeout(()=>fail(Error('기기 등록 시간이 초과됐어요.')),12000);
   await push.register();const token=await registered;
   if(!same(user)||epoch!==subscriptionEpoch)throw Error('계정이 바뀌었어요.');
   await ctx().rpc('register',{platform,token});
  }finally{clearTimeout(timer);await Promise.allSettled(handles.map(h=>h.remove()));}
 }
 async function toggle(){
  const user=id();if(working||!same(user))return;working=true;deviceError='';repaint();
  try{
   if(nativeCheck)await nativeCheck;if(!same(user))return;
   if(enabled){subscriptionEpoch++;await ctx().rpc('unregister',{platform});if(same(user))enabled=false;}
   else {
    let p=await push.checkPermissions();if(['prompt','prompt-with-rationale'].includes(p.receive))p=await push.requestPermissions();
    if(p.receive!=='granted')throw Error('휴대폰 설정에서 매니의 알림을 허용해 주세요.');
    if(!same(user))return;await register(user);if(same(user))enabled=true;
   }
   if(same(user))void sample(user,{hq_choice:enabled},true);
  }catch(e){if(same(user)){deviceError=e.message;void sample(user,{},true);}}finally{if(same(user)){working=false;repaint();}}
 }
 class Inbox extends HTMLElement{
  connectedCallback(){this.extra=[];this.more=true;this.draw();void refresh();}
  failed(){if(!data)this.replaceChildren(node('p','공지를 불러오지 못했어요.'),btn('다시 시도',()=>refresh(true)));}
  draw(){
   const user=id();if(this.user!==user){this.user=user;this.extra=[];this.more=true;}
   this.replaceChildren();if(!user)return;
   if(native){const b=btn(working?'기기 연결 중…':enabled?'본사 공지 푸시 끄기':'본사 공지 푸시 받기',toggle,'mn-pref');b.disabled=working;this.append(b);if(deviceError)this.append(node('p',deviceError,'mn-error'));}
   if(!data){this.append(node('p','공지를 불러오는 중이에요.'));return;}
   const items=[...new Map([...data.items,...(this.extra||[])].map(r=>[r.id,r])).values()];
   if(!items.length)this.append(node('p','받은 본사 공지가 없어요.'));
   for(const row of items){const b=btn('',()=>details(row.id,user),'mn-row');b.append(node('span',row.title),node('small',(row.read_at?'읽음':'새 공지')+' · '+stamp(row.created_at)));this.append(b);}
   if(items.length>=25&&this.more){const last=items.at(-1);const b=btn('이전 공지 더 보기',async()=>{b.disabled=true;try{
    const next=await ctx().rpc('feed',{before_time:last.created_at,before_id:last.id});if(!same(user)||!this.isConnected)return;
    this.extra.push(...next.items);this.more=next.items.length===25;this.draw();
   }catch(e){b.disabled=false;b.textContent='다시 불러오기';}});this.append(b);}
  }
 }
 customElements.define('manee-member-inbox',Inbox);
 if(native){
  push.addListener('pushNotificationActionPerformed',a=>{const n=a?.notification?.data;if(a.actionId==='tap'&&n?.kind==='hq_notice'&&uuid.test(n.noticeId)){pendingTap=n.noticeId;void refresh(true);}}).catch(()=>{});
  push.addListener('pushNotificationReceived',n=>{if(n?.data?.kind==='hq_notice')void refresh(true);}).catch(()=>{});
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){nativeCheck=null;lastSample=0;void refresh(true);}});
 setInterval(()=>{if(!document.hidden)void refresh();},60000);
 window.ManeeMemberNotices={refresh,back,businessChoice:value=>sample(id(),{business_choice:value},true)};void refresh();
})();
