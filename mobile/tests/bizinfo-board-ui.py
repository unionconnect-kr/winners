"""Run with Playwright Chromium. All notices and sessions in this test are fixtures."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

src = Path(__file__).resolve().parents[1] / "src"
items = [{
    "id": f"PBLN_{31-i}", "title": f"테스트 공고 {31-i}",
    "category": "지원사업" if i % 2 else "정책자금·대출",
    "posted": f"2026-07-{31-i:02}", "agency": "테스트 기관",
    "body": "\n\n".join(["지원 대상과 신청 안내를 확인해 주세요."] * 55),
    "method": "- 온라인 신청 : https://example.org/apply", "aliases": [],
} for i in range(18)]
items[0]["aliases"] = ["OLS_123"]

def make_page(browser, count, width):
    page = browser.new_page(viewport={"width":width, "height":700}, is_mobile=True, has_touch=True)
    page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1">'
                     '<div style="height:1100px"></div><manee-notice-card></manee-notice-card>'
                     '<div style="height:1100px"></div>')
    page.evaluate("""items=>{
        window.MANEE_CONFIG={environment:'staging',projectRef:'obpkzecgswnfuyhwvncd'};
        window.MANEE_HANDLE_BACK=()=>false;
        window.maneeReadBizinfo=async()=>({data:{items,state:'success'}});
    }""", items[:count])
    page.add_style_tag(path=src / "bizinfo-stage.css")
    page.add_script_tag(path=src / "bizinfo-stage.js")
    return page

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_BINARY") or None,
                                args=["--no-sandbox"])
    for size in (0,1,3,18):
        page = make_page(browser, size, 320)
        expect(page.locator('.biz-card .biz-row')).to_have_count(min(size,3))
        page.get_by_role('button',name='소상공인 공고 전체보기').click()
        expect(page.locator('.biz-scroll .biz-row')).to_have_count(size)
        assert page.locator('.biz-sheet').evaluate('e=>e.scrollWidth===e.clientWidth')
        page.close()

    page = make_page(browser,18,390)
    opener = page.get_by_role('button',name='소상공인 공고 전체보기')
    opener.scroll_into_view_if_needed()
    offset = page.evaluate('scrollY')
    opener.click()
    dialog = page.get_by_role('dialog')
    body = dialog.locator('.biz-scroll')
    home = page.locator('.biz-card').bounding_box()['y']
    head = dialog.locator('.biz-bar').bounding_box()['y']
    cdp = page.context.new_cdp_session(page)

    def check_boundaries():
        box = body.bounding_box()
        x = round(box['x']+box['width']/2)
        y = round(box['y']+box['height']/2)
        for direction in (-1,1):
            body.evaluate('(e,d)=>{e.scrollTop=d<0?0:e.scrollHeight}',direction)
            page.mouse.move(x,y)
            page.mouse.wheel(0, direction*1000)
            cdp.send('Input.synthesizeScrollGesture', {
                'x':x,'y':y,'yDistance':-direction*180,'speed':1200,'gestureSourceType':'touch'})
            assert abs(page.locator('.biz-card').bounding_box()['y']-home)<1
            assert abs(dialog.locator('.biz-bar').bounding_box()['y']-head)<1
    check_boundaries()
    dialog.get_by_role('button',name='지원사업',exact=True).click()
    expect(body.locator('.biz-row')).to_have_count(9)
    target = body.locator('.biz-row').nth(6)
    target.scroll_into_view_if_needed()
    list_offset = body.evaluate('e=>e.scrollTop')
    target.click()
    check_boundaries()
    source = dialog.get_by_role('link',name='기업마당 원문 보기 ↗')
    assert source.evaluate('e=>getComputedStyle(e).textDecorationLine')=='none'
    expect(dialog.get_by_role('link',name='온라인 신청 ↗')).to_have_attribute('href','https://example.org/apply')
    assert page.evaluate('window.MANEE_HANDLE_BACK()')
    assert list_offset==body.evaluate('e=>e.scrollTop')
    expect(target).to_be_focused()
    dialog.get_by_role('button',name='닫기').click()
    assert offset==page.evaluate('scrollY')
    expect(opener).to_be_focused()
    assert not page.evaluate('window.MANEE_HANDLE_BACK()')
    page.evaluate("window.maneeShowLinkedNotice('OLS_123')")
    expect(dialog.get_by_text(items[0]['title'],exact=True)).to_be_visible()
    page.keyboard.press('Escape')
    expect(dialog.locator('.biz-tabs')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('.biz-sheet')).to_have_count(0)
    browser.close()
print('Passed notice home limits, publication order, filters, touch and wheel containment, native back, focus and links.')
