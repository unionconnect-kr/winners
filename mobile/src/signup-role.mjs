export function chooseSignupRole(document) {
  const existing = document.getElementById('manee-signup-role');
  if (existing) return existing.roleChoice;

  const dialog = document.createElement('dialog');
  dialog.id = 'manee-signup-role';
  dialog.className = 'manee-entry-dialog';
  dialog.setAttribute('aria-labelledby', 'manee-signup-role-title');
  dialog.innerHTML = `<form>
    <h2 id="manee-signup-role-title" tabindex="-1" autofocus aria-live="polite">어떤 역할로 가입하시나요?</h2>
    <fieldset aria-label="가입할 역할">
      <label>
        <input type="radio" name="signupRole" value="owner">
        <span class="signup-role-card">
          <span class="signup-role-icon owner" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6.5 14v11a1.5 1.5 0 0 0 1.5 1.5h16a1.5 1.5 0 0 0 1.5-1.5V14"/>
              <path fill="#efd6a6" d="M7.7 5.5h16.6l2.8 7.2a3.6 3.6 0 0 1-5.6 2.8 3.7 3.7 0 0 1-5.5 0 3.7 3.7 0 0 1-5.5 0 3.6 3.6 0 0 1-5.6-2.8z"/>
              <path d="m12.4 6.1-1.6 6.3m8.8-6.3 1.6 6.3M15 26.5V20h5v6.5"/>
            </svg>
          </span>
          <strong>사장님</strong>
          <small>내 매장을 등록하고 <br>직원을 초대해요.</small>
        </span>
      </label>
      <label>
        <input type="radio" name="signupRole" value="staff">
        <span class="signup-role-card">
          <span class="signup-role-icon staff" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="22.5" cy="11.5" r="3.1" fill="#b6dbca"/>
              <path d="M22 18.4c3.5 0 5.8 2.3 5.8 5.5v.6h-3.6"/>
              <circle cx="13" cy="10" r="4.4" fill="#b6dbca"/>
              <path d="M4.8 25.5V24a8.2 6.4 0 0 1 16.4 0v1.5z" fill="#e6f3ec"/>
            </svg>
          </span>
          <strong>직원·매니저</strong>
          <small>받은 매장코드로 <br>연결을 요청해요.</small>
        </span>
      </label>
    </fieldset>
    <div class="signup-role-actions">
      <button type="button">돌아가기</button>
      <button type="submit" class="manee-dialog-primary" disabled>확인</button>
    </div>
  </form>`;

  const form = dialog.querySelector('form');
  const title = dialog.querySelector('h2');
  const confirm = form.querySelector('[type="submit"]');
  const selected = () => form.querySelector('input:checked')?.value;
  form.onchange = () => {
    title.textContent = selected() === 'owner' ? '사장님이 맞으신가요?' : '직원이 맞으신가요?';
    confirm.disabled = false;
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (selected()) dialog.close(selected());
  };
  form.querySelector('[type="button"]').onclick = () => dialog.close();
  dialog.roleChoice = new Promise(resolve => {
    dialog.addEventListener('close', () => {
      const role = dialog.returnValue;
      dialog.remove();
      resolve(role === 'owner' || role === 'staff' ? role : null);
    }, {once: true});
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog.roleChoice;
}
