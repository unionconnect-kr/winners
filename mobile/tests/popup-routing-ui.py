"""Verify app links from inbox, warm/cold push and each image in the assembled 1.77 app."""
import importlib.util
import json
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

mobile=Path(__file__).resolve().parents[1]
assets=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else mobile/'www'
spec=importlib.util.spec_from_file_location('board',mobile/'tests/bizinfo-board-ui.py')
board=importlib.util.module_from_spec(spec);spec.loader.exec_module(board)
anchor='  initializeSocialLogin();'
test_state="""
  window.runAccount=(role='storeOwner')=>{
    state.role=role;state.authProfile={user_id:'fixture-owner'};state.splashDone=true;state.loading=false;
    state.myStores=['QA매장'];state.store=state.homeStore=state.myStores[0];
    state.section='dashboard';state.staffView='home';state.dashboardData=[];state.dashboardLoading=true;state.staffList=[];
    state.myCrewId='test-worker';state.crew=[{id:'test-worker',name:'테스트 직원',isManager:false,salesAccess:false}];
    window.maneeSupportRoute.rpc=window.supportFixture.rpc;
    window.maneeMemberContext.deviceStatus=async()=>{};
    window.maneeMemberContext.rpc=async(action,data={})=>{
      calls.push([action,data]);
      if(action==='feed')return {carousel:slides.length?{key:'v1',slides}:null,items:[{id:nid,title:'테스트 안내',created_at:'2026-12-03'}],unread:1};
      if(action==='open'){if(data.id!==nid)throw Error('접근할 수 없는 안내입니다.');return {id:nid,title:'테스트 안내',body:'내용',destination:target};}
      if(action==='dismiss_carousel'){slides=[];return true;}
      if(action==='device')return false;
    };
    window.maneeMemberContext.popupImages=async paths=>Object.fromEntries(paths.map(path=>[path,picture]));
    window.routeState=()=>[state.role,state.section,state.scheduleTab,state.staffView];
    window.inbox=()=>window.maneeSupportOwnerNavigation('alerts');
    render();
  };
  return;
"""
html=(assets/'index.html').read_text()
assert html.count(anchor)==1
html=html.replace(anchor,test_state+anchor).replace('<script src="member-notices.js">','<script>window.installTestPush()</script><script src="member-notices.js">')
fixture="""
window.nid='12345678-aaaa-4801-9000-000000000001';window.callbacks={};window.calls=[];
window.picture='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=';
window.target={type:'government_notice',id:'OLS_123'};window.slides=[];
window.mkSlides=n=>{slides=Array.from({length:n},(_,i)=>({path:'slide-'+i,alt:'이미지 '+(i+1),destination:i===0?{type:'none'}:{type:'government'}}));};
window.installTestPush=()=>{window.Capacitor={...window.Capacitor,getPlatform:()=>'android',Plugins:{...window.Capacitor.Plugins,PushNotifications:{addListener:async(k,f)=>{callbacks[k]=f;return {remove(){}}},checkPermissions:async()=>({receive:'denied'})}}};};
window.tap=(id=nid)=>callbacks.pushNotificationActionPerformed({actionId:'tap',notification:{data:{kind:'hq_notice',noticeId:id}}});
"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(**board.options())
    p=browser.new_page(viewport={'width':360,'height':760},has_touch=True,is_mobile=True)
    p.set_default_timeout(6500)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    def serve(r):
        u=urlparse(r.request.url);name=u.path.lstrip('/')
        if u.netloc!='mobile.test' or r.request.method!='GET':r.abort();return
        if not name:r.fulfill(content_type='text/html;charset=utf-8',body=html);return
        if name=='secure-auth.js':
            r.fulfill(content_type='text/javascript',body='window.MANEE_SECURE_STORAGE={ready:Promise.resolve(),area:()=>localStorage,wrap:v=>v,flush:async()=>{}};');return
        f=(assets/name).resolve()
        if f.is_relative_to(assets) and f.is_file():r.fulfill(content_type=mimetypes.guess_type(name)[0] or 'application/octet-stream',body=f.read_bytes())
        else:r.fulfill(status=404)
    p.route('**/*',serve)
    p.add_init_script((mobile/'tests/support-board-fixture.js').read_text()+'\nwindow.supportFixture=fakeSupport('+json.dumps(board.items,ensure_ascii=False)+');\n'+fixture)
    def reset():
        p.goto('https://mobile.test/')
        p.wait_for_function("typeof runAccount==='function' && typeof window.callbacks?.pushNotificationActionPerformed==='function'")
    reset()
    p.evaluate('tap()')
    assert not p.evaluate("calls.some(c=>c[0]==='open')")
    p.evaluate('runAccount()')
    expect(p.locator('.biz-detail h3')).to_have_text(board.items[0]['title'])
    p.evaluate("target={type:'home'};tap()")
    expect(p.locator('manee-notice-card')).to_be_visible()
    p.evaluate("target={type:'schedule'};inbox()")
    p.locator('manee-member-inbox .mn-row').last.click()
    p.wait_for_function("routeState()[1]==='schedule'&&routeState()[2]==='calendar'")
    p.evaluate("target={type:'sales'};tap()");p.wait_for_function("routeState()[1]==='sales'")
    p.evaluate("tap('12345678-aaaa-4801-9000-000000000002')")
    expect(p.get_by_role('dialog').get_by_text('접근할 수 없는 안내입니다.')).to_be_visible()
    p.get_by_role('button',name='닫기',exact=True).click()
    p.evaluate("runAccount('staff');target={type:'sales'};tap()")
    expect(p.get_by_role('dialog').get_by_role('button',name='연결 화면 다시 열기')).to_be_visible()
    assert p.evaluate("routeState()[3]")!='sales'
    p.get_by_role('button',name='닫기',exact=True).click()
    reset();p.clock.install();p.evaluate('mkSlides(4);runAccount()')
    gallery=p.locator('dialog manee-popup-gallery');expect(gallery.locator('.mw-count')).to_have_text('1 / 4')
    assert p.evaluate("document.documentElement.classList.contains('mn-lock')")
    expect(gallery.locator('.mw-image-link')).to_be_hidden()
    p.clock.run_for(5100);expect(gallery.locator('.mw-count')).to_have_text('2 / 4')
    for i in [3,4,1]:
        gallery.get_by_role('button',name='다음 이미지').click();expect(gallery.locator('.mw-count')).to_have_text(f'{i} / 4')
    gallery.evaluate("""n=>{const frame=n.querySelector('.mw-image');for(const [type,x] of [['touchstart',200],['touchend',90]]){
      const point=new Touch({target:frame,identifier:1,clientX:x,clientY:10});frame.dispatchEvent(new TouchEvent(type,{touches:type==='touchstart'?[point]:[],changedTouches:[point],bubbles:true}));}}""")
    expect(gallery.locator('.mw-count')).to_have_text('2 / 4')
    p.clock.run_for(600);gallery.get_by_role('button',name='이미지 2 · 연결된 화면 열기').click()
    expect(p.get_by_role('dialog')).to_have_count(0);expect(p.locator('manee-support-board')).to_be_visible()
    assert p.evaluate("calls.some(([a])=>a==='dismiss_carousel')")
    reset();p.evaluate('mkSlides(1);runAccount()');expect(gallery.locator('img')).to_have_attribute('alt','이미지 1')
    expect(gallery.locator('.mw-controls')).to_be_hidden()
    p.evaluate('slides=[];ManeeMemberNotices.refresh(true)');expect(p.get_by_role('dialog')).to_have_count(0)
    p.emulate_media(reduced_motion='reduce');reset();p.evaluate('mkSlides(2);runAccount()')
    expect(gallery.get_by_role('button',name='자동 넘김 재생')).to_be_visible()
    p.get_by_role('dialog').get_by_role('button',name='닫기').click();expect(p.get_by_role('dialog')).to_have_count(0)
    assert not errors,errors
    print('PASS cold/warm tap, inbox and role routes, recipient restriction, one/four images, 5-second rotation, wrap, swipe, image link, dismissal, withdrawal, reduced motion')
    browser.close()
