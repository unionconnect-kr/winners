import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {chooseSignupRole} from '../src/signup-role.mjs';
import {installSignupRoleConfirmation,recordConfirmedSocialRole} from './android-deferred-html.mjs';

const releaseAsset = name => readFileSync(new URL('../release139/assets/' + name, import.meta.url), 'utf8');
const html = installSignupRoleConfirmation(releaseAsset('index.html'));
const section = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
const signupFunctions =
  section('  async function startRoleSignup()', '  function bindLandingEvents()') +
  section('  function socialSignupChoice(', '  function renderSocialSignupScreen(') +
  section('  async function enterNewSocialSignup(', '  function socialProviderIcon(');

function fixture() {
  const {window} = new JSDOM('<body></body>', {url:'https://signup.test',runScripts:'outside-only'});
  const document = window.document;
  const dialogs = window.HTMLDialogElement.prototype;
  dialogs.showModal = function() { this.open = true; };
  dialogs.close = function(value = '') {
    this.returnValue = value;
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  const calls = [];
  Object.assign(window, {
    chooseSignupRole, state:{role:'landing',landingTab:'owner',authEntryView:'choose'},
    MANEE_CONFIG:{projectRef:'staging'}, MANEE_SOCIAL_NATIVE:{},
    render:() => {}, resolveIdentity:async () => calls.push('login'),
    db:{auth:{
      getSession:async () => ({data:{session:{user:{id:'alice'}}}}),
      signOut:async () => { calls.push('cancel'); return {}; }
    }},
    socialSignupDialog:(_context, _provider, role) => calls.push(role),
    socialRequest:async () => ({registered:false,userId:'alice'}),
    socialController:{complete:async () => ({handled:true,provider:'naver',role:'owner',intent:'signin'})}
  });
  window.eval(signupFunctions);
  function pick(role) { document.querySelector('input[value="' + role + '"]').click(); }
  function confirm() { document.querySelector('button[type="submit"]').click(); }
  function cancel() { document.querySelector('button[type="button"]').click(); }
  return {window,document,calls,pick,confirm,cancel};
}

test('signup starts unselected on both login tabs and advances only after the chosen role is confirmed', async () => {
  for (const [initial, role, question] of [['owner','staff','직원이 맞으신가요?'],['staff','owner','사장님이 맞으신가요?']]) {
    const f = fixture();
    f.window.state.landingTab = initial;
    const done = f.window.startRoleSignup();
    assert.equal(f.document.querySelector('input:checked'), null);
    assert.equal(f.document.querySelector('[type="submit"]').disabled, true);
    f.pick(initial);
    f.pick(role);
    assert.equal(f.document.querySelector('h2').textContent, question);
    assert.equal(f.window.state.authEntryView, 'choose');
    f.confirm();
    await done;
    assert.equal(f.window.state.landingTab, role);
    assert.equal(f.window.state.authEntryView, 'signup');
    assert.equal(f.document.querySelector('dialog'), null);
  }
});

test('back discards the pending role and the next signup starts with neither role chosen', async () => {
  const f = fixture();
  let done = f.window.startRoleSignup();
  f.pick('staff');
  f.cancel();
  await done;
  assert.equal(f.window.state.authEntryView, 'choose');
  done = f.window.startRoleSignup();
  assert.equal(f.document.querySelector('input:checked'), null);
  f.document.querySelector('dialog').close();
  await done;
  assert.deepEqual(f.calls, []);
});

test('an unregistered social login asks for a role despite the default owner login tab', async () => {
  const f = fixture();
  const done = f.window.finishSocialLogin('callback');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.calls, []);
  assert.equal(f.document.querySelector('input:checked'), null);
  f.pick('staff');
  f.confirm();
  await done;
  assert.deepEqual(f.calls, ['staff']);
});

test('explicitly confirmed OAuth signup resumes directly and registered login skips the signup screen', async () => {
  const f = fixture();
  f.window.socialController.complete = async () => ({handled:true,provider:'naver',role:'staff',signupRoleConfirmed:true});
  await f.window.finishSocialLogin('callback');
  assert.deepEqual(f.calls, ['staff']);
  f.window.socialRequest = async () => ({registered:true,userId:'alice'});
  await f.window.finishSocialLogin('callback');
  assert.deepEqual(f.calls, ['staff','login']);
  assert.equal(f.document.querySelector('dialog'), null);
});

test('cancelling the social role chooser aborts signup and a switched session cannot open a form', async () => {
  const f = fixture(), context = {userId:'alice'};
  let done = f.window.enterNewSocialSignup(context, 'naver', null);
  f.cancel();
  await done;
  assert.deepEqual(f.calls, ['cancel','login']);
  done = f.window.enterNewSocialSignup(context,'naver',null);
  f.window.db.auth.getSession = async () => ({data:{session:{user:{id:'bob'}}}});
  f.pick('owner'); f.confirm();
  await done;
  assert.deepEqual(f.calls, ['cancel','login']);
});

test('a saved pre-upgrade default role cannot be treated as a confirmed selection', () => {
  const f = fixture(), context = {userId:'alice'};
  f.window.localStorage.setItem('manee:staging:social-signup-choice',JSON.stringify({userId:'alice',provider:'naver',role:'owner',at:Date.now()}));
  assert.equal(f.window.socialSignupChoice(context,'naver'), null);
  f.window.socialSignupChoice(context,'naver','staff');
  assert.equal(f.window.socialSignupChoice(context,'naver'), 'staff');
  assert.equal(f.window.socialSignupChoice({userId:'bob'},'naver'), null);
});

test('only a signup method chosen after role confirmation marks its own OAuth request', async () => {
  const f = fixture(), w = f.window;
  w.eval(recordConfirmedSocialRole(releaseAsset('social-auth.js')));
  const controller = w.MANEE_SOCIAL_AUTH.createController({
    supabase:{createClient:() => ({auth:{signInWithOAuth:async () => ({data:{url:'https://test.invalid/auth/v1/authorize'}})}})},
    db:{auth:{getSession:async () => ({data:{session:null}})}},
    config:{projectRef:'test',supabaseUrl:'https://test.invalid',socialProviders:{naver:true}},
    storage:w.localStorage, getLocation:() => w.location.href, open:async () => {}, random:() => 'one-flow',
    fetch:async () => ({ok:true,json:async () => ({external:{}})})
  });
  for (const confirmed of [true,false]) {
    await controller.begin('naver',{role:'owner',...(confirmed ? {signupRoleConfirmed:true} : {})});
    assert.equal(controller.pending().signupRoleConfirmed, confirmed);
    controller.cancel();
  }
});
