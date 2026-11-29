export const PLAY_INSTALL = 'https://play.google.com/store/apps/details?id=kr.co.manee.app';
export const APPLE_INSTALL = 'https://apps.apple.com/kr/app/id6820833544';

export function staffInviteText(store, code) {
  if (!store?.trim() || !code?.trim()) throw Error('매장 이름과 연결코드를 확인해 주세요.');
  return ['[' + store.trim() + '] 매니 직원 초대', '',
    '매니 앱에서 직원으로 가입하거나 로그인한 뒤, 아래 매장코드로 연결을 요청해 주세요. 사장님이 확인 후 승인할게요.',
    '매장코드 ' + code.trim(), '', '안드로이드 ' + PLAY_INSTALL, '아이폰 ' + APPLE_INSTALL].join('\n');
}

export function openStaffInvite({getContext,loadCode,share,document,clipboard}) {
  const c = {...getContext()};
  if (c?.role !== 'storeOwner' || !c.storeId || !c.userId || document.getElementById('manee-staff-invite')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'manee-staff-invite';
  dialog.className = 'manee-entry-dialog manee-invite-sheet';
  dialog.setAttribute('aria-labelledby','manee-invite-title');
  dialog.setAttribute('aria-describedby','manee-invite-help');
  dialog.innerHTML = `
    <h2 id="manee-invite-title" tabindex="-1" autofocus>직원 초대하기</h2>
    <p id="manee-invite-help">설치 링크와 매장코드를 함께 보내세요.</p>
    <div class="manee-invite-ticket">
      <div class="manee-invite-store-row">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9M3 10l1.6-5.2a1 1 0 0 1 1-.8h12.8a1 1 0 0 1 1 .8L21 10H3Zm7 10v-5h4v5"/></svg>
        <strong class="manee-invite-store"></strong>
      </div>
      <div class="manee-invite-code-panel">
        <div role="status" aria-atomic="true">
          <span class="manee-invite-code-label">매장코드</span>
          <strong class="manee-invite-code" dir="ltr" hidden></strong>
          <span class="manee-invite-state"></span>
        </div>
        <button type="button" data-invite-retry hidden>코드 다시 불러오기</button>
      </div>
    </div>
    <p class="manee-invite-feedback" aria-live="polite"></p>
    <textarea readonly aria-label="직원 초대 메시지" hidden></textarea>
    <button type="button" data-invite-send class="manee-dialog-primary" disabled>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"/></svg>
      카카오톡·문자로 초대하기
    </button>
    <div class="manee-invite-actions">
      <button type="button" data-invite-copy disabled>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2.5"/><path d="M15.5 5.5v-.8a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h.6"/></svg>
        <span data-invite-copy-label aria-live="polite">초대 문구 복사</span>
      </button>
      <button type="button" data-invite-close>나중에</button>
    </div>`;
  const get = selector => dialog.querySelector(selector);
  const send = get('[data-invite-send]'), copy = get('[data-invite-copy]'), retry = get('[data-invite-retry]');
  const codeValue = get('.manee-invite-code'), stateText = get('.manee-invite-state');
  const feedback = get('.manee-invite-feedback'), message = get('textarea');
  get('.manee-invite-store').textContent = c.storeName;
  const current = () => {
    const next = getContext();
    return dialog.isConnected && next?.role === 'storeOwner' && next.storeId === c.storeId && next.userId === c.userId;
  };
  const close = () => { if (dialog.open) dialog.close(); };
  const fallback = () => {
    get('[data-invite-copy-label]').textContent = '초대 문구 복사';
    feedback.textContent = '아래 초대 문구를 복사해서 보내 주세요.';
    message.hidden = false;
    message.focus();
    message.select();
  };
  async function load() {
    retry.hidden = true;
    stateText.textContent = '불러오는 중…';
    try {
      const code = await loadCode(c.storeId);
      if (!current()) { close(); return; }
      message.value = staffInviteText(c.storeName,code);
      codeValue.textContent = code.trim();
      codeValue.hidden = false;
      stateText.textContent = '';
      send.disabled = false; copy.disabled = false;
    } catch { if (current()) { stateText.textContent='코드를 불러오지 못했어요.'; retry.hidden=false; } else close(); }
  }
  send.onclick = async () => {
    if (!current()) { close(); return; }
    send.disabled = true;
    try { await share(message.value); }
    catch (e) { if (current() && e.name !== 'AbortError') fallback(); }
    finally { send.disabled=false; }
  };
  copy.onclick = async () => {
    if (!current()) { close(); return; }
    try {
      await clipboard.writeText(message.value);
      if (current()) {
        get('[data-invite-copy-label]').textContent = '복사했어요';
        message.hidden = true;
        feedback.textContent = '';
      }
    }
    catch { if (current()) fallback(); }
  };
  retry.onclick = load; get('[data-invite-close]').onclick = close;
  dialog.addEventListener('close',() => dialog.remove(),{once:true});
  document.body.append(dialog); dialog.showModal(); void load();
}
