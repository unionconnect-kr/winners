import {createSubscriptionSheet, subscriptionButton, closeSubscriptionSheet, reuseSubscriptionSheet} from './subscription-sheet.mjs';

export function regularMonthlyOffer(products, productId) {
  if (!/^manee\.store[1-9]\d*\.monthly$/.test(productId || '')) return null;
  const offers = products?.find(product => product.productId === productId)?.offers;
  const base = offers?.find(offer => {
    const phase = offer.phases?.[0];
    return offer.basePlanId === 'monthly' && offer.offerId == null && typeof offer.offerToken === 'string'
      && offer.offerToken.length > 0 && offer.phases?.length === 1 && phase.currency === 'KRW'
      && phase.period === 'P1M' && phase.recurrenceMode === 1 && Number(phase.amountMicros) === 9900000000;
  });
  return base ? {productId, offerToken:base.offerToken, regularPlan:true} : null;
}

export function createAndroidTrialUI({getContext, billing, document, openExisting}) {
  const shown = new Set();
  let sequence = 0;
  const owner = () => {
    const c = getContext();
    return c?.role === 'storeOwner' && c.userId && c.storeId ? {...c} : null;
  };
  const current = c => {
    const next = owner();
    return next?.userId === c.userId && next?.storeId === c.storeId;
  };
  const read = async c => {
    const {data, error} = await c.db.rpc('manee_android_trial_access', {p_store_id:c.storeId});
    if (error || typeof data?.canWrite !== 'boolean' || typeof data.enforced !== 'boolean'
        || !Object.hasOwn(data,'androidTrial')) throw Error('이용 기간을 확인하지 못했어요. 다시 확인해 주세요.');
    return data;
  };
  function canBuy(access) {
    return access.enforced && !access.canWrite && !access.androidTrial?.active;
  }
  async function checkExpiry() {
    const c = owner();
    if (!c) return;
    const attempt = ++sequence;
    try {
      const a = await read(c);
      if (!current(c) || sequence !== attempt || !a.androidTrial || !canBuy(a)) return;
      const key = c.userId + '/' + a.androidTrial.endsAt;
      if (shown.has(key)) return;
      shown.add(key);
      open();
    } catch { /* A status read never blocks entry to the store. */ }
  }
  function open() {
    const c = owner();
    if (!c || reuseSubscriptionSheet(document,'manee-android-billing') || reuseSubscriptionSheet(document,'manee-subscription-status')) return;
    const view = createSubscriptionSheet(document,{id:'manee-subscription-status',title:'매니 이용권',storeName:c.storeName});
    const same = () => view.sheet.isConnected && current(c);
    let selected = null;
    let busy = false;
    const controls = [];
    function action(label, run, kind) {
      const b = subscriptionButton(view,label,async () => {
        if (busy) return;
        if (!same()) { closeSubscriptionSheet(view.sheet); return; }
        busy = true;
        controls.forEach(button => button.disabled = true);
        try { await run(); }
        catch (e) { if (same()) view.status.textContent = e.message || '다시 시도해 주세요.'; }
        finally { busy = false; controls.forEach(button => button.disabled = false); }
      },kind);
      controls.push(b);
      return b;
    }
    const buy = action('월 9,900원으로 계속 이용하기',async () => {
      const a = await read(c);
      if (!same()) return;
      if (!selected || !canBuy(a)) { await load(); return; }
      const result = await billing.purchase(selected);
      if (!same()) return;
      if (result.status === 'cancelled') { view.status.textContent='결제를 취소했어요. 원할 때 다시 구독할 수 있어요.'; return; }
      if (result.status === 'pending') { view.status.textContent='Google Play 승인을 기다리고 있어요. 구매 복원으로 확인할 수 있어요.'; return; }
      await load();
    });
    buy.hidden = true;
    action('닫기',() => closeSubscriptionSheet(view.sheet),'secondary');
    action('기존 구독 복원',async () => {
      const result = await billing.restore();
      if (!same()) return;
      await load();
      if (same() && result.status === 'empty') view.status.textContent = '복원할 Google Play 구독이 없어요.';
    },'link');
    action('상태 새로고침',load,'link');
    async function load() {
      buy.hidden = true;
      selected = null;
      view.label.textContent = '사장님 아이디 이용권';
      view.price.textContent = '이용권 확인 중';
      view.after.textContent = '';
      view.status.textContent = '';
      view.summary.textContent = '이 아이디로 운영하는 모든 매장에 적용돼요.';
      view.terms.textContent = '무료체험은 인증한 휴대폰 번호당 한 번이에요. 유료 구독은 Google Play에서 직접 승인한 날부터 월 9,900원(부가세 포함)이며 매월 갱신돼요. Play 스토어에서 구독을 관리할 수 있어요.';
      const access = await read(c);
      if (!same()) return;
      const trial = access.androidTrial;
      if (!trial) { closeSubscriptionSheet(view.sheet); openExisting(); return; }
      if (access.hqBenefit?.active) {
        view.price.textContent = '본사 제공 이용권 이용 중';
        view.status.textContent = '현재 매장의 업무를 이용할 수 있어요.';
        return;
      }
      if (trial.active) {
        view.price.textContent = '60일 무료체험 중';
        const until = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(trial.endsAt));
        view.after.textContent = '체험 종료 ' + until;
        view.status.textContent = '체험 후 계속 이용할 때 직접 구독을 선택해 주세요.';
        return;
      }
      if (!canBuy(access)) {
        view.price.textContent = access.hqBenefit?.active ? '본사 제공 이용권 이용 중' : '매장 이용 가능';
        view.status.textContent = '현재 매장의 업무를 이용할 수 있어요.';
        return;
      }
      view.price.textContent = trial && !trial.usedPhone ? '60일 무료체험이 끝났어요' : '매니 월 구독';
      view.after.textContent = '아이디당 월 9,900원 · 부가세 포함';
      view.status.textContent = trial?.usedPhone ? '이 번호는 무료체험을 이미 사용했어요.' : '계속 이용하려면 구독을 선택해 주세요.';
      const info = await billing.status();
      if (!same()) return;
      if (info.active || info.otherPlatformActive || (info.testOnly && info.testActive)) {
        view.price.textContent = '구독 이용 중';
        view.status.textContent = '매장 이용권을 다시 확인하려면 상태 새로고침을 눌러 주세요.';
        return;
      }
      if (!info.ready) { view.status.textContent = '구독 상품 연결을 확인하지 못했어요. 잠시 후 다시 확인해 주세요.'; return; }
      const catalog = await billing.products();
      if (!same()) return;
      selected = regularMonthlyOffer(catalog.products,info.productId);
      if (!selected) { view.status.textContent = 'Google Play의 월 9,900원 기본 상품을 확인하지 못했어요. 상태를 새로고침해 주세요.'; return; }
      buy.hidden = false;
    }
    view.sheet.addEventListener('cancel',e => { if (busy) e.preventDefault(); });
    view.sheet.addEventListener('close',() => view.sheet.remove(),{once:true});
    document.body.append(view.sheet);
    view.sheet.showModal();
    void load().catch(e => { if (same()) view.status.textContent=e.message; });
  }
  return {open,checkExpiry};
}
