function replaceOnce(html, marker, replacement) {
  if (html.split(marker).length !== 2) throw Error('Android signup or invitation entry point changed: ' + marker.slice(0,80));
  return html.replace(marker, () => replacement);
}

export function installDeferredOwnerSignup(html) {
  const from = html.indexOf('  function renderOwnerSignupOffer(');
  const to = html.indexOf('  function ownerSignupDraft()',from);
  if (from < 0 || to < 0) throw Error('Owner signup information is missing');
  const offer = `  function renderOwnerSignupOffer(hasFranchise=false,compact=false){
    const title='결제수단 등록 없이 60일 무료체험';
    const terms='인증한 휴대폰 번호당 한 번이에요. 체험이 끝나면 이용권을 안내해 드려요. 직접 구독을 선택하면 아이디당 월 9,900원(부가세 포함)이에요.';
    if(compact)return '<p class="signup-offer-compact"><strong>'+title+'</strong><br>'+terms+'</p>';
    const franchise=hasFranchise?'입력한 프랜차이즈 코드가 확인되면 계약 요금이 적용돼요.':'프랜차이즈 계약 매장은 별도 요금이 적용될 수 있어요.';
    return '<aside class="signup-offer" aria-label="60일 무료체험 안내"><strong>'+title+'</strong><p>'+terms+'</p><p>한 아이디로 운영하는 모든 매장에 적용돼요.</p><p class="signup-offer-franchise">'+franchise+'</p></aside>';
  }
`;
  html = html.slice(0,from) + offer + html.slice(to);
  html = replaceOnce(html,'aria-label="1개월 무료체험 안내"','aria-label="60일 무료체험 안내"');
  html = replaceOnce(html,'callManeeAuthApi("manee-signup", payload)','callManeeAuthApi("manee-signup", {...payload,signupBilling:"android_deferred_60"})');
  html = replaceOnce(html,"...verifiedSignup,provider,role:chosenRole,","...verifiedSignup,provider,role:chosenRole,...(chosenRole==='owner'?{signupBilling:'android_deferred_60'}:{}),");
  const hookStart = html.indexOf('  async function offerSignupSubscription(){');
  const hookEnd = html.indexOf('  async function submitOwnerRequest(){',hookStart);
  if (hookStart < 0 || hookEnd < 0) throw Error('Expected existing signup checkout hook');
  html = html.slice(0,hookStart) + html.slice(hookEnd);
  html = replaceOnce(html,'      await offerSignupSubscription();\n','');
  html = replaceOnce(html,"if(chosenRole==='owner')await offerSignupSubscription();",'');
  html = replaceOnce(html,"    await becomeStoreOwner(target, alive);","    await becomeStoreOwner(target, alive);\n    if(alive())void window.MANEE_NATIVE.checkTrialExpiry?.();");
  return html;
}

export function installStaffInvitation(html) {
  const bind = html.split('\n').filter(line => line.startsWith("    bind('[data-setup-share]'"));
  if (bind.length !== 1) throw Error('Expected one setup share button');
  html = replaceOnce(html,bind[0],"    bind('[data-setup-share]',inviteCurrentStoreStaff);");
  html = replaceOnce(html,'data-setup-share>직원에게 공유','data-setup-share>카카오톡·문자로 초대하기');
  html = replaceOnce(html,"staffAuthButton('copy-store-code','매장코드 복사')","staffAuthButton('copy-store-code','매장코드 복사')+'<button type=\"button\" class=\"setup-primary\" data-staff-invite-share>카카오톡·문자로 초대하기</button>'");
  html = replaceOnce(html,'  function bindOwnerUIEvents(){',`  function inviteCurrentStoreStaff(){
    window.MANEE_NATIVE.inviteStaff(async storeId=>{
      const access=await staffPortal('owner_list',{store_id:storeId});
      return access.store_join_code;
    });
  }
  function bindOwnerUIEvents(){
    const shareStaffButton=document.querySelector('[data-staff-invite-share]');
    if(shareStaffButton)shareStaffButton.onclick=inviteCurrentStoreStaff;`);
  html = replaceOnce(html,'  async function finishOnboarding(){\n    const store=state.store;',`  async function finishOnboarding(){
    const store=state.store, storeId=currentStoreId(), userId=state.authProfile?.user_id;
    const firstSetup=state.storeOnboardingMap?.[store]===false && !(state.myStores||[]).some(name=>state.storeOnboardingMap?.[name]===true);`);
  const finished = "    rememberOwnerSetup('review');state.onboardingStep=null;state.ownerSetupDraft=null;state.section='dashboard';state.homeStore=state.store;render();";
  return replaceOnce(html,finished,finished+"\n    if(firstSetup && state.role==='storeOwner' && currentStoreId()===storeId && state.authProfile?.user_id===userId)inviteCurrentStoreStaff();");
}
