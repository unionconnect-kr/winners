"""Test the home and inline support board with synthetic approved notices."""
import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

mobile = Path(__file__).resolve().parents[1]
src = mobile / 'src'
items = [
    dict(id=f'PBLN_{23-i}', title=f'지역 소상공인 지원 {23-i:02}', posted=f'2026-11-{23-i:02}',
         agency='테스트은행' if i%2 else '지역재단', category='정책자금·대출' if i%2 else '지원사업',
         period='예산 소진시까지',body='사업개요입니다.\n\n- 입점 지원',method='- 신청하기 : https://example.org/apply',
         aliases=['OLS_123'] if i==0 else []) for i in range(23)]
def options():
    args=json.loads(os.getenv('CHROMIUM_ARGS','["--no-sandbox"]'))
    return dict(executable_path=os.getenv('CHROMIUM_BINARY') or None,args=args)

def browser_page(browser,count,width,records=None):
    page=browser.new_page(viewport=dict(width=width,height=720),is_mobile=True,has_touch=True)
    page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><main></main>')
    page.add_script_tag(path=mobile/'tests/support-board-fixture.js')
    page.evaluate("""items=>{
      window.MANEE_CONFIG={environment:'staging',projectRef:'obpkzecgswnfuyhwvncd'};
      const service=window.testService=window.fakeSupport(items);
      window.home=()=>document.querySelector('main').innerHTML='<manee-notice-card></manee-notice-card>';
      window.maneeSupportRoute={user:service.user,rpc:service.rpc,icon:()=>'<span class="owner-section-icon blue" aria-hidden="true"></span>',
        open:id=>{ManeeSupport.enter(id);document.querySelector('main').innerHTML='<manee-support-board></manee-support-board>';return true;},leave:home};
      window.MANEE_HANDLE_BACK=()=>document.querySelector('manee-support-board').back();home();
    }""",(items if records is None else records)[:count])
    page.add_style_tag(path=src/'bizinfo-stage.css')
    page.add_script_tag(path=src/'bizinfo-stage.js')
    return page

def run():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(**options())
        for count,width in [(0,320),(1,360),(3,390),(23,320)]:
            p=browser_page(browser,count,width)
            errors=[];p.on('pageerror',lambda exc:errors.append(str(exc)))
            card=p.locator('manee-notice-card')
            expect(card.locator('.biz-row')).to_have_count(min(count,3))
            assert card.evaluate('e=>getComputedStyle(e).borderTopWidth')=='3px'
            p.get_by_role('button',name='소상공인 공고 전체보기').click()
            board=p.locator('manee-support-board')
            expect(p.get_by_role('dialog')).to_have_count(0)
            expect(board.locator('.biz-count')).to_contain_text(f'공고 {count}건')
            expect(board.locator('.biz-result')).to_have_count(min(count,10))
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
            if count!=23:
                if count==0: expect(board.locator('.biz-message')).to_have_text('현재 게시된 공고가 없어요.')
                assert not errors,errors
                p.close();continue
            search=p.get_by_role('searchbox')
            search.fill('테스트은행')
            expect(board.locator('.biz-count')).to_have_text('공고 11건 · 최신순')
            p.get_by_role('button',name='정책자금·대출',exact=True).click()
            p.get_by_role('button',name='다음',exact=True).click()
            expect(board.locator('.biz-result')).to_have_count(1)
            original=board.locator('.biz-row-title').inner_text()
            board.locator('.biz-row').click()
            expect(board.locator('.biz-detail h3')).to_have_text(original)
            assert board.get_by_role('link',name='기업마당 원문 보기 ↗').evaluate('e=>getComputedStyle(e).textDecorationLine')=='none'
            expect(board.get_by_role('link',name='신청하기 ↗')).to_have_attribute('href','https://example.org/apply')
            p.evaluate('MANEE_HANDLE_BACK()')
            expect(search).to_have_value('테스트은행')
            expect(p.get_by_role('button',name='2페이지')).to_have_attribute('aria-current','page')
            expect(board.locator('.biz-row')).to_be_focused()
            p.get_by_role('button',name='전체',exact=True).click()
            search.fill('')
            expect(board.locator('.biz-count')).to_contain_text('23건')
            p.get_by_role('button',name='3페이지').click()
            expect(board.locator('.biz-result')).to_have_count(3)
            p.evaluate("testService.failures.add('favorite')")
            board.locator('.biz-heart').first.click()
            expect(board.locator('.biz-status')).to_contain_text('저장하지 못')
            board.locator('.biz-heart').first.click()
            expect(board.locator('.biz-heart').first).to_have_attribute('aria-pressed','true')
            p.get_by_role('button',name='즐겨찾기',exact=True).click()
            expect(board.locator('.biz-result')).to_have_count(1)
            p.evaluate("testService.use('owner-b');home();maneeSupportRoute.open()")
            p.get_by_role('button',name='즐겨찾기',exact=True).click()
            expect(board.locator('.biz-message')).to_contain_text('즐겨찾기한 공고가 없어요.')
            p.evaluate("testService.use('owner-a');home();maneeSupportRoute.open()")
            p.get_by_role('button',name='즐겨찾기',exact=True).click()
            expect(board.locator('.biz-result')).to_have_count(1)
            board.locator('.biz-heart').click()
            expect(board.locator('.biz-result')).to_have_count(0)
            p.get_by_role('button',name='즐겨찾기',exact=True).click()
            p.evaluate("testService.delays.set('지역 소상공인',650)")
            search.fill('지역 소상공인')
            p.wait_for_timeout(270)
            search.fill('없음')
            expect(board.locator('.biz-message')).to_contain_text('조건에 맞는 공고가 없어요.')
            p.wait_for_timeout(500)
            expect(board.locator('.biz-result')).to_have_count(0)
            p.evaluate("testService.failures.add('list')")
            search.fill('지역재단')
            expect(board.get_by_role('button',name='다시 시도')).to_be_visible()
            board.get_by_role('button',name='다시 시도').click()
            expect(board.locator('.biz-count')).to_contain_text('12건')
            p.evaluate("maneeShowLinkedNotice('OLS_123')")
            expect(board.locator('.biz-detail h3')).to_have_text(items[0]['title'])
            expect(board.get_by_role('link',name='소진공 정책자금 원문 보기 ↗')).to_be_visible()
            assert not errors,errors
            p.close()
        many=[dict(items[0],id=f'PBLN_{2000-i}',title=f'공고 {i+1}') for i in range(106)]
        p=browser_page(browser,len(many),320,many)
        p.get_by_role('button',name='소상공인 공고 전체보기').click()
        jump=p.get_by_role('spinbutton',name='페이지 이동')
        jump.fill('11')
        p.get_by_role('button',name='이동',exact=True).click()
        expect(p.locator('.biz-result')).to_have_count(6)
        expect(p.locator('.biz-row-title').first).to_have_text('공고 101')
        expect(p.get_by_role('button',name='다음',exact=True)).to_be_disabled()
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        browser.close()
    print('PASS home, pagination, account favorites, search, filters, empty/error states, inline detail, back, source links and a 320px screen.')

if __name__=='__main__':run()
