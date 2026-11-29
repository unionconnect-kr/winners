export function chooseSignupRole(document) {
  const existing = document.getElementById('manee-signup-role');
  if (existing) return existing.roleChoice;

  const dialog = document.createElement('dialog');
  dialog.id = 'manee-signup-role';
  dialog.setAttribute('aria-labelledby', 'manee-signup-role-title');
  dialog.innerHTML = `<form>
    <h2 id="manee-signup-role-title" tabindex="-1" autofocus aria-live="polite">어떤 역할로 가입하시나요?</h2>
    <fieldset aria-label="가입할 역할">
      <label><input type="radio" name="signupRole" value="owner"><span><strong>사장님</strong><small>내 매장을 등록하고 직원을 초대해요.</small></span></label>
      <label><input type="radio" name="signupRole" value="staff"><span><strong>직원·매니저</strong><small>사장님이 초대한 매장에 연결해요.</small></span></label>
    </fieldset>
    <div class="signup-role-actions"><button type="button">돌아가기</button><button type="submit" disabled>확인</button></div>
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
