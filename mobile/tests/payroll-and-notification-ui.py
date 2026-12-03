"""Exercise the packaged 1.77 payroll fields and native-notice UI with synthetic users."""
import importlib.util
import json
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

mobile = Path(__file__).resolve().parents[1]
assets = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else mobile/'www'
spec = importlib.util.spec_from_file_location('board', mobile/'tests/bizinfo-board-ui.py')
board = importlib.util.module_from_spec(spec)
spec.loader.exec_module(board)
anchor = '  initializeSocialLogin();'
page_source = (assets/'index.html').read_text()
assert page_source.count(anchor)==1
payroll_page = page_source.replace(anchor, """
  window.testPay=(role, modal=false)=>{
    state.role=role;state.authProfile={user_id:'test-owner'};state.store='테스트 매장';
    const date='2026-12-01', key=m163Key(date);
    state.m163Work={key,date,rows:[{id:'qa-shift',name:'테스트 직원',check_in:'19:07',check_out:'02:00'}]};
    state.reportManualWork={key,date,rows:[{id:'qa-manual',name:'수기 직원',shifts:[]}],drafts:{}};
    const host=document.getElementById('app');host.innerHTML=modal
      ? '<div class="s3 s3-overlay"><section class="s3-sheet"><div class="s3-body">'+m163WorkRows(date,'qa-shift')+'</div></section></div>'
      : '<main class="content"><section class="s-card">'+manualReportPanel(date)+m163WorkRows(date)+'</section></main>';
    host.querySelectorAll('details').forEach(d=>d.open=true);
    host.querySelectorAll('form').forEach(f=>f.onsubmit=e=>e.preventDefault());
  };
  return;
""" + anchor)
notice_document = """<!doctype html><meta charset=utf-8><link rel=stylesheet href=member-notices.css>
<meta name=viewport content="width=device-width,initial-scale=1"><manee-member-inbox></manee-member-inbox>
<script>
window.MANEE_CONFIG={projectRef:'obpkzecgswnfuyhwvncd',environment:'staging'};
let permission='prompt',user='owner-a',on=false,asked=0,calls=[],listeners={},reports=[];
let popup={id:'f5130f50-c032-4582-a2ec-97b05e17a142',title:'테스트 하단 팝업',body:'테스트 내용'};
const nativePush={async checkPermissions(){return {receive:permission}},async requestPermissions(){asked++;permission='granted';return {receive:permission}},
  async addListener(k,h){listeners[k]=h;return {remove(){delete listeners[k]}}},async createChannel(){},
  async register(){listeners.registration({value:'fixture_test_token'})}};
window.Capacitor={getPlatform:()=>'android',Plugins:{PushNotifications:nativePush}};
window.maneeMemberContext={user:()=>user,home:()=>true,ready:()=>true,deviceStatus:async d=>reports.push(d),
  async rpc(a,d){calls.push(a);if(a==='device')return on;if(a==='register')return on=true;if(a==='unregister')return on=false;
    if(a==='feed')return {popup,items:[{id:'f5130f50-c032-4582-a2ec-97b05e17a142',title:'매장 소식',created_at:'2026-12-01'}]};
    if(a==='dismiss'){popup=null;return true}if(a==='open')return {id:d.id,title:'매장 소식',body:'본문'};}};
</script><script src=member-notices.js></script>"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(**board.options())
    p=browser.new_page(is_mobile=True,has_touch=True,viewport={'width':360,'height':780})
    p.set_default_timeout(7000)
    def serve(r):
        u=urlparse(r.request.url);name=u.path.lstrip('/')
        if u.netloc!='mobile.test' or r.request.method!='GET':r.abort();return
        if name in ('pay','notices'):r.fulfill(content_type='text/html;charset=utf-8',body=payroll_page if name=='pay' else notice_document);return
        if name=='secure-auth.js':
            r.fulfill(content_type='text/javascript',body='window.MANEE_SECURE_STORAGE={ready:Promise.resolve(),area:()=>localStorage,wrap:v=>v,flush:async()=>{}};');return
        f=(assets/name).resolve()
        if f.is_relative_to(assets) and f.is_file():r.fulfill(content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream',body=f.read_bytes())
        else:r.fulfill(status=404)
    p.route('**/*',serve)
    p.goto('https://mobile.test/pay');p.wait_for_function("typeof testPay==='function'")
    layouts=0
    for width in (320,360,412):
        p.set_viewport_size({'width':width,'height':780})
        for size in (16,24):
            p.evaluate("sz=>document.documentElement.style.fontSize=sz+'px'",size)
            for role,modal in [('storeOwner',False),('staff',False),('staff',True)]:
                p.evaluate('args=>testPay(...args)',[role,modal])
                forms=p.locator('.m163-work,.owner-manual-row form')
                assert forms.count()==(1 if modal else 2)
                for f in forms.all():
                    v=f.evaluate("""f=>{
                      const rect=n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y,r:b.right,b:b.bottom,w:b.width,h:b.height}};
                      const labels=Array.from(f.querySelectorAll('label')).slice(0,2);
                      return {f:rect(f),b:rect(f.querySelector('[type=submit]')),fields:labels.map(l=>[rect(l),rect(l.querySelector('select'))])};
                    }""")
                    a,b=[pair[1] for pair in v['fields']]
                    assert abs(a['w']-b['w'])<1 and a['h']>=44 and b['h']>=44,v
                    assert (abs(a['y']-b['y'])<=1 and a['r']<=b['x']+1) or (abs(a['x']-b['x'])<=1 and a['b']<b['y']),v
                    assert all(i['y']>l['y']+12 and i['r']<=v['f']['r']+1 for l,i in v['fields']),v
                    assert v['b']['y']>=b['b']-1 and abs(v['b']['w']-v['f']['w'])<4,v
                    start,end=[f.locator(f'select[name="{key}"]') for key in ('start','end')]
                    assert start.locator('option').count()==49 and end.locator('option').count()==49
                    start.select_option('19:00');end.select_option('02:00')
                    assert f.evaluate("e=>[new FormData(e).get('start'),new FormData(e).get('end')]")==['19:00','02:00']
                    layouts+=1
    print('PASS payroll field geometry and overnight 30-minute selections,', layouts, 'form/role/size combinations')
    p.goto('https://mobile.test/notices')
    dlg=p.get_by_role('dialog');expect(dlg).to_be_visible()
    assert p.evaluate("asked===0 && reports.some(r=>r.permission==='prompt')")
    assert p.evaluate("document.documentElement.classList.contains('mn-lock')")
    p.evaluate("popup=null;ManeeMemberNotices.refresh(true)");expect(dlg).to_have_count(0)
    p.evaluate("popup={id:'second',title:'두 번째 공지',body:'본문'};ManeeMemberNotices.refresh(true)")
    expect(dlg).to_be_visible();p.evaluate("ManeeMemberNotices.back()");expect(dlg).to_have_count(0)
    p.get_by_role('button',name='본사 공지 푸시 받기').click()
    p.wait_for_function("reports.some(r=>r.hq_choice===true && r.permission==='granted')")
    p.get_by_role('button',name='본사 공지 푸시 끄기').click()
    p.wait_for_function("reports.some(r=>r.hq_choice===false)")
    p.evaluate("ManeeMemberNotices.businessChoice(true)")
    assert p.evaluate("asked===1 && reports.some(r=>r.business_choice===true)")
    p.evaluate("permission='denied';document.dispatchEvent(new Event('visibilitychange'))")
    p.wait_for_function("reports.at(-1).permission==='denied'")
    p.get_by_role('button',name='매장 소식',exact=False).click();expect(dlg).to_be_visible()
    p.evaluate("user='owner-b';ManeeMemberNotices.refresh(true)");expect(dlg).to_have_count(0)
    assert p.evaluate("!document.documentElement.classList.contains('mn-lock') && asked===1")
    print('PASS bottom sheet, withdrawal, dismiss, inbox, explicit opt-in/out and passive owner permission samples')
    browser.close()
