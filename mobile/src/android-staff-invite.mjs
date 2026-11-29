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
  dialog.className = 'manee-invite-sheet';
  dialog.setAttribute('aria-labelledby','manee-invite-title');
  dialog.innerHTML = '<h2 id="manee-invite-title">직원들을 초대해 주세요</h2><p class="manee-invite-store"></p><p>설치 링크와 매장코드를 카카오톡이나 문자로 함께 보내세요.</p><p role="status"></p><textarea readonly aria-label="직원 초대 메시지" hidden></textarea><button type="button" data-invite-send disabled>카카오톡·문자로 초대하기</button><button type="button" data-invite-copy disabled>초대 문구 복사</button><button type="button" data-invite-retry hidden>코드 다시 불러오기</button><button type="button" data-invite-close>나중에</button>';
  const get = selector => dialog.querySelector(selector);
  const send = get('[data-invite-send]'), copy = get('[data-invite-copy]'), retry = get('[data-invite-retry]');
  const status = get('[role=status]'), message = get('textarea');
  get('.manee-invite-store').textContent = c.storeName;
  const current = () => {
    const next = getContext();
    return dialog.isConnected && next?.role === 'storeOwner' && next.storeId === c.storeId && next.userId === c.userId;
  };
  const close = () => { if (dialog.open) dialog.close(); };
  const fallback = () => { message.hidden=false; message.focus(); message.select(); status.textContent='아래 초대 문구를 복사해서 보내 주세요.'; };
  async function load() {
    retry.hidden = true; status.textContent = '매장코드를 불러오고 있어요.';
    try {
      const code = await loadCode(c.storeId);
      if (!current()) { close(); return; }
      message.value = staffInviteText(c.storeName,code);
      status.textContent = '매장코드 ' + code;
      send.disabled = false; copy.disabled = false;
    } catch { if (current()) { status.textContent='매장코드를 불러오지 못했어요.'; retry.hidden=false; } else close(); }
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
    try { await clipboard.writeText(message.value); if (current()) status.textContent='초대 문구를 복사했어요.'; }
    catch { if (current()) fallback(); }
  };
  retry.onclick = load; get('[data-invite-close]').onclick = close;
  dialog.addEventListener('close',() => dialog.remove(),{once:true});
  document.body.append(dialog); dialog.showModal(); void load();
}
