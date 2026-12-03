(() => {
  'use strict';
  const config = window.MANEE_CONFIG;
  if (config?.environment !== 'staging' || config.projectRef !== 'obpkzecgswnfuyhwvncd') return;

  const homeLimit = 3;
  const categories = ['전체', '정책자금·대출', '지원사업'];
  let pending, cache, expires = 0, activeBoard;

  async function feed() {
    if (cache && Date.now() < expires) return cache;
    if (!pending) {
      pending = Promise.resolve().then(() => window.maneeReadBizinfo()).then(({data, error}) => {
        if (error || !Array.isArray(data?.items)) throw Error('공고를 불러오지 못했어요.');
        // staging_bizinfo_board returns reviewed publications ordered by posted DESC NULLS LAST, id.
        cache = data;
        expires = Date.now() + 60000;
        return data;
      }).finally(() => { pending = null; });
    }
    return pending;
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, action, className) {
    const node = element('button', text, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function link(text, url, className) {
    const node = element('a', text, className);
    node.href = url;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }

  function dateLabel(posted) {
    return (posted || '').slice(0, 10).replaceAll('-', '.');
  }

  function noticeRow(item, open) {
    const row = button('', () => open(item, row), 'biz-row');
    const top = element('span', null, 'biz-row-meta');
    if (item.category) top.append(element('span', item.category, 'biz-badge'));
    if (item.posted) top.append(element('span', dateLabel(item.posted), 'biz-date'));
    row.append(top, element('strong', item.title, 'biz-row-title'));
    const meta = [item.agency, item.period].filter(Boolean).join(' · ');
    if (meta) row.append(element('span', meta, 'biz-row-sub'));
    return row;
  }

  function appendText(node, line) {
    // A named application URL is presented as a single descriptive action.
    const named = line.match(/^(.+?)\s*[:：]\s*(https?:\/\/[^\s"'<>]+)$/i);
    if (named) {
      try {
        node.append(link(named[1].trim() + ' ↗', new URL(named[2]).href, 'biz-inline-link'));
        return;
      } catch { /* Preserve malformed source lines as text. */ }
    }
    for (const part of line.split(/(https?:\/\/[^\s<>"']+)/gi)) {
      if (!/^https?:\/\//i.test(part)) { node.append(document.createTextNode(part)); continue; }
      let address = part.replace(/[.,;]+$/, '');
      while (address.endsWith(')') && address.split(')').length > address.split('(').length) address = address.slice(0, -1);
      try {
        const url = new URL(address);
        node.append(link(url.host + ' ↗', url.href, 'biz-inline-link'), document.createTextNode(part.slice(address.length)));
      } catch { node.append(document.createTextNode(part)); }
    }
  }

  function content(value) {
    const box = element('div', null, 'biz-copy');
    for (const paragraph of value.split(/\n\s*\n/)) {
      let prose, list;
      for (const line of paragraph.split('\n').map(s => s.trim()).filter(Boolean)) {
        const bullet = line.match(/^[-•▪]\s+(.+)$/);
        if (bullet) {
          if (!list) { list = element('ul'); box.append(list); }
          const li = element('li');
          appendText(li, bullet[1]);
          list.append(li);
          prose = null;
        } else {
          list = null;
          if (!prose) { prose = element('p'); box.append(prose); } else prose.append(element('br'));
          appendText(prose, line.replace(/^☞\s*/, ''));
        }
      }
    }
    return box;
  }

  function detail(item, body, footer) {
    const hero = element('header', null, 'biz-detail-head');
    const meta = element('div', null, 'biz-row-meta');
    if (item.category) meta.append(element('span', item.category, 'biz-badge'));
    if (item.source_category && item.source_category !== item.category) meta.append(element('span', item.source_category));
    if (item.posted) meta.append(element('span', dateLabel(item.posted), 'biz-date'));
    hero.append(meta, element('h3', item.title));
    body.append(hero);

    const facts = element('dl', null, 'biz-facts');
    function fact(name, value) {
      if (!value) return;
      const row = element('div');
      row.append(element('dt', name), element('dd', value));
      facts.append(row);
    }
    fact('신청기간', item.period || '원문에서 확인');
    fact('지원 대상', item.target);
    fact('소관부처·지자체', item.authority);
    if (item.operating_agency) fact('사업수행기관', item.operating_agency);
    else if (item.agency !== item.authority) fact('담당 기관', item.agency);
    fact('대출 구분', item.loan_type);
    body.append(facts);
    for (const [title, value] of [['사업개요', item.body], ['신청방법', item.method]]) {
      if (!value) continue;
      const section = element('section', null, 'biz-section');
      section.append(element('h4', title), content(value));
      body.append(section);
    }

    for (const id of new Set([item.id, ...(item.aliases || [])])) {
      let label, url;
      if (/^PBLN_\d+$/.test(id)) {
        label = '기업마당';
        url = 'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=' + id;
      } else if (/^OLS_\d+$/.test(id)) {
        label = '소진공 정책자금';
        url = 'https://ols.semas.or.kr/ols/man/SMAN052M/page.do?bbsTypeCd=01&bltwtrSeq=' + id.slice(4);
      } else continue;
      footer.append(link(label + ' 원문 보기 ↗', url, 'biz-source'));
    }
    footer.hidden = !footer.childElementCount;
  }

  function lockPage(opener) {
    const root = document.documentElement;
    const scroll = document.scrollingElement;
    const x = window.scrollX, y = window.scrollY;
    const parents = [];
    for (let n = opener?.parentElement; n && n !== document.body; n = n.parentElement) {
      if (n !== scroll && (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth)) {
        parents.push([n, n.scrollLeft, n.scrollTop]);
      }
    }
    root.style.setProperty('--biz-lock-top', -y + 'px');
    root.style.setProperty('--biz-lock-left', -x + 'px');
    root.classList.add('biz-open');
    return () => {
      root.classList.remove('biz-open');
      root.style.removeProperty('--biz-lock-top');
      root.style.removeProperty('--biz-lock-left');
      opener?.focus({preventScroll: true});
      for (const [node, left, top] of parents) { node.scrollLeft = left; node.scrollTop = top; }
      window.scrollTo({left:x, top:y, behavior:'instant'});
    };
  }

  function containGestures(dlg, body) {
    const atEdge = delta => delta < 0 ? body.scrollTop <= 0 :
      delta > 0 && Math.ceil(body.scrollTop + body.clientHeight) >= body.scrollHeight;
    const block = (event, delta) => {
      if (event.cancelable && (!body.contains(event.target) || atEdge(delta))) event.preventDefault();
    };
    let y;
    dlg.addEventListener('touchstart', event => { y = event.touches[0]?.clientY; }, {passive:true});
    dlg.addEventListener('touchmove', event => {
      if (event.touches.length !== 1) return;
      const next = event.touches[0].clientY;
      if (y !== undefined) block(event, y - next);
      y = next;
    }, {passive:false});
    dlg.addEventListener('wheel', event => { if (!event.ctrlKey) block(event, event.deltaY); }, {passive:false});
  }

  function openBoard(data, first, opener = document.activeElement) {
    if (activeBoard) return;
    const dlg = element('dialog', null, 'biz-sheet');
    dlg.setAttribute('aria-labelledby', 'biz-board-title');
    const header = element('div', null, 'biz-bar');
    const title = element('h2');
    title.id = 'biz-board-title'; title.tabIndex = -1;
    const back = button('‹ 목록', () => paintList(true), 'biz-back');
    const close = button('닫기', closeBoard, 'biz-close');
    header.append(back, title, close);
    const filters = element('div', null, 'biz-tabs');
    filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', '공고 분류');
    const body = element('div', null, 'biz-scroll');
    const footer = element('div', null, 'biz-footer');
    dlg.append(header, filters, body, footer);
    let choice = '전체', listOffset = 0, listId, inDetail = false;
    function paintList(restore) {
      inDetail = false; back.hidden = true; title.textContent = '소상공인 공고';
      filters.hidden = false; footer.hidden = true;
      for (const b of filters.children) b.setAttribute('aria-pressed', String(b.textContent === choice));
      const rows = data.items.filter(item => choice === '전체' || item.category === choice);
      body.replaceChildren();
      for (const item of rows) {
        const row = noticeRow(item, n => {
          listOffset = body.scrollTop; listId = n.id;
          paintDetail(n);
        });
        row.dataset.notice = item.id;
        body.append(row);
      }
      if (!rows.length) body.append(element('p', '표시할 공고가 없어요.', 'biz-message'));
      body.scrollTop = restore ? listOffset : 0;
      if (restore) {
        const target = [...body.children].find(n => n.dataset.notice === listId);
        (target || title).focus({preventScroll:true});
      }
    }
    function paintDetail(item) {
      inDetail = true; title.textContent = '공고 상세'; back.hidden = false; filters.hidden = true;
      body.replaceChildren(); footer.replaceChildren(); detail(item, body, footer); body.scrollTop = 0;
      if (dlg.open) title.focus({preventScroll:true});
    }
    for (const name of categories) {
      filters.append(button(name, () => { choice = name; listOffset = 0; listId = null; paintList(false); }));
    }

    const backAction = () => { if (inDetail) paintList(true); else closeBoard(); return true; };
    dlg.addEventListener('cancel', event => { event.preventDefault(); backAction(); });
    dlg.addEventListener('click', event => {
      if (event.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeBoard();
    });
    containGestures(dlg, body);
    first ? paintDetail(first) : paintList(false);
    document.body.append(dlg);
    const unlock = lockPage(opener);
    const previousBack = window.MANEE_HANDLE_BACK;
    activeBoard = dlg;
    window.MANEE_HANDLE_BACK = backAction;
    function closeBoard() {
      dlg.close();
      cleanup();
    }
    function cleanup() {
      if (activeBoard !== dlg) return;
      if (window.MANEE_HANDLE_BACK === backAction) window.MANEE_HANDLE_BACK = previousBack;
      activeBoard = null; dlg.remove(); unlock();
    }
    dlg.addEventListener('close', cleanup, {once:true});
    try { dlg.showModal(); title.focus({preventScroll:true}); }
    catch (error) { cleanup(); throw error; }
  }

  window.maneeShowLinkedNotice = async id => {
    const data = await feed();
    const item = data.items.find(row => row.id === id || row.aliases?.includes(id));
    if (!item) throw Error('현재 게시 중인 공고를 찾을 수 없어요.');
    openBoard(data, item);
  };
  window.maneeOpenSupportNotices = async opener => openBoard(await feed(), null, opener);

  class NoticeCard extends HTMLElement {
    async connectedCallback() {
      this.classList.add('oh-card', 'biz-card');
      const header = element('div', null, 'oh-ov-head biz-card-head');
      const all = button('전체보기 ›', () => this.load(true, all), 'biz-all');
      all.setAttribute('aria-label', '소상공인 공고 전체보기');
      header.append(element('h3', '소상공인 공고'), all);
      this.rows = element('div', null, 'biz-home-rows');
      this.replaceChildren(header, this.rows);
      await this.load(false);
    }
    async load(showAll, opener) {
      try {
        const data = await feed();
        if (!this.isConnected) return;
        const rows = data.items.slice(0, homeLimit).map(item => noticeRow(item, (n, row) => openBoard(data, n, row)));
        this.rows.replaceChildren(...rows);
        if (!rows.length) this.rows.append(element('p', '현재 게시된 공고가 없어요.', 'biz-message'));
        if (showAll) openBoard(data, null, opener);
      } catch {
        if (!this.isConnected) return;
        this.rows.replaceChildren(element('p', '공고를 불러오지 못했어요.', 'biz-message'),
          button('다시 시도', () => this.load(showAll, this.querySelector('.biz-all')), 'biz-retry'));
      }
    }
  }
  if (!customElements.get('manee-notice-card')) customElements.define('manee-notice-card', NoticeCard);
})();
