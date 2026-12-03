"""Exercise real 1.77 dashboard, owner navigation, linked staff notice, and Android Back with fixture accounts."""
import importlib.util
import json
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect

mobile=Path(__file__).resolve().parents[1]
stage=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else mobile/'www'
spec=importlib.util.spec_from_file_location('support_tests',mobile/'tests/bizinfo-board-ui.py')
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
anchor='  initializeSocialLogin();'
html=(stage/'index.html').read_text()
assert html.count(anchor)==1
html=html.replace(anchor,"""  window.supportFixtureStart=role=>{
    state.role=role;state.authProfile={user_id:'owner-a'};state.section='dashboard';state.staffView='home';
    state.splashDone=true;state.loading=false;state.homeStore='__all__';state.myStores=['QA매장 하나','QA매장 둘'];
    state.store='QA매장 하나';state.dashboardData=[];state.dashboardLoading=true;state.staffList=[];
    const fake=window.supportFixture;window.maneeSupportRoute.rpc=fake.rpc;
    window.maneeMemberContext.rpc=async(action)=>action==='open'?{id:'member-notice',title:'지원 소식',body:'게시된 공고를 확인하세요.',related_id:'OLS_123'}:{items:[{id:'member-notice',title:'지원 소식',body:'게시된 공고를 확인하세요.',created_at:'2026-12-01'}]};
    window.supportFixtureManager=()=>{
      state.role='staff';state.staffView='checklist';state.teamTab='ann';state.myCrewId='qa-staff';
      state.crew=[{id:'qa-staff',name:'QA매니저',isManager:true}];state.supportMemberView=null;render();
    };
    window.supportFixtureSingleStore=()=>{state.homeStore=state.store;state.myStores=[state.store];};
    window.supportFixtureState=()=>({role:state.role,section:state.section,scope:state.homeStore});
    render();
  };
  return;
"""+anchor)
with sync_playwright() as pw:
    browser=pw.chromium.launch(**ui.options())
    p=browser.new_page(viewport={'width':360,'height':760},is_mobile=True,has_touch=True)
    p.set_default_timeout(6000)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    def serve(r):
        u=urlparse(r.request.url); name=unquote(u.path.lstrip('/'))
        if u.netloc!='manee-qa.local' or r.request.method!='GET':
            r.abort();return
        if name in ('','index.html'):
            r.fulfill(content_type='text/html;charset=utf-8',body=html);return
        if name=='secure-auth.js':
            r.fulfill(content_type='text/javascript',body='window.MANEE_SECURE_STORAGE={ready:Promise.resolve(),area:()=>localStorage,wrap:v=>v,flush:async()=>{}};');return
        f=stage/name
        if not f.is_relative_to(stage) or not f.is_file(): r.fulfill(status=404);return
        r.fulfill(body=f.read_bytes(),content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
    p.route('**/*',serve)
    p.add_init_script((mobile/'tests/support-board-fixture.js').read_text()+'\nwindow.supportFixture=fakeSupport('+json.dumps(ui.items,ensure_ascii=False)+');')
    p.goto('https://manee-qa.local/index.html')
    p.wait_for_function("typeof supportFixtureStart==='function'")
    p.evaluate("supportFixtureStart('storeOwner')")
    card=p.locator('manee-notice-card')
    expect(card.locator('.biz-row')).to_have_count(3)
    assert card.evaluate("e=>e.nextElementSibling?.innerText.includes('사장님 사용법')")
    assert card.locator('.owner-section-icon.blue svg').count()==1
    assert card.evaluate("e=>[e,...document.querySelectorAll('.oh-attendance,.oh-overview')].every(c=>getComputedStyle(c).borderTopWidth==='3px')")
    card.locator('.biz-heading-button').click()
    tabs=p.locator('main .owner-tabs')
    assert tabs.locator('button').all_text_contents()==['체크리스트','예약','정부지원','공지']
    expect(tabs.get_by_role('button',name='정부지원')).to_have_attribute('aria-current','page')
    expect(p.get_by_role('navigation',name='주 메뉴').get_by_role('button',name='운영')).to_have_attribute('aria-current','page')
    expect(p.locator('manee-support-board .biz-row')).to_have_count(10)
    assert p.evaluate('supportFixtureState()')==dict(role='storeOwner',section='government',scope='__all__')
    assert p.get_by_role('dialog').count()==0
    p.evaluate('MANEE_HANDLE_BACK()')
    expect(card).to_be_visible()
    card.locator('.biz-row').first.click()
    expect(p.locator('.biz-detail h3')).to_have_text(ui.items[0]['title'])
    p.evaluate('MANEE_HANDLE_BACK()')
    p.get_by_role('button',name='2페이지').click()
    expect(p.locator('.biz-pager [aria-current=page]')).to_have_text('2')
    tabs.get_by_role('button',name='예약',exact=True).click()
    expect(p.locator('#owner-store-choice')).to_be_visible()
    p.locator('#owner-store-choice-close').click()
    p.evaluate('supportFixtureSingleStore()')
    tabs.get_by_role('button',name='예약',exact=True).click()
    expect(tabs.get_by_role('button',name='예약')).to_have_attribute('aria-current','page')
    tabs.get_by_role('button',name='정부지원',exact=True).click()
    expect(p.locator('.biz-pager [aria-current=page]')).to_have_text('2')
    p.evaluate("supportFixtureStart('staff')")
    p.evaluate("document.querySelector('main, #app').append(document.createElement('manee-member-inbox'))")
    p.locator('manee-member-inbox .mn-row').last.click()
    dialog=p.get_by_role('dialog')
    expect(dialog).to_be_visible()
    dialog.get_by_role('button',name='연결된 공고 보기').click()
    expect(dialog).to_have_count(0)
    expect(p.locator('main.biz-member-page .biz-detail h3')).to_have_text(ui.items[0]['title'])
    assert p.evaluate('supportFixtureState().role')=='staff'
    p.get_by_role('button',name='이전 화면').click()
    expect(p.locator('manee-support-board')).to_have_count(0)
    p.evaluate('supportFixtureManager()')
    manager_tabs=p.locator('[role=tablist]')
    expect(manager_tabs.get_by_role('tab',name='정부지원')).to_be_visible()
    assert manager_tabs.get_by_role('tab').all_text_contents()[-2:]==['정부지원','공지']
    manager_tabs.get_by_role('tab',name='정부지원').click()
    expect(manager_tabs.get_by_role('tab',name='정부지원')).to_have_attribute('aria-selected','true')
    expect(p.get_by_role('navigation',name='주 메뉴').get_by_role('button',name='운영')).to_have_attribute('aria-current','page')
    expect(p.locator('manee-support-board .biz-row')).to_have_count(10)
    p.locator('manee-support-board .biz-row').first.click()
    p.evaluate('MANEE_HANDLE_BACK()')
    expect(p.locator('manee-support-board .biz-detail')).to_have_count(0)
    p.evaluate('MANEE_HANDLE_BACK()')
    expect(manager_tabs.get_by_role('tab',name='공지')).to_have_attribute('aria-selected','true')
    assert not errors,errors
    print('PASS 1.77 home, matching colored headers, multi-store navigation, inline list/detail, bottom tabs, Back and role-preserving linked staff detail.')
    browser.close()
