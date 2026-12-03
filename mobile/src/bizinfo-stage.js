(() => {
  'use strict';
  const config = window.MANEE_CONFIG;
  if (config?.environment !== 'staging' || config.projectRef !== 'obpkzecgswnfuyhwvncd') return;

  const route = () => window.maneeSupportRoute;
  const categories = ['', '정책자금·대출', '지원사업'];
  let user, view, cache = new Map(), writes = new Set();
  function session() {
    const next = route()?.user();
    if (user !== next || !view) {
      user = next;
      view = {query:'', category:'', favorites:false, page:1, id:null, listY:0, focusId:null};
      cache = new Map();
      writes = new Set();
    }
    return view;
  }
  function read(action, payload = {}) {
    session();
    if (!user) return Promise.reject(Error('로그인이 필요해요.'));
    const key = JSON.stringify([action,payload]);
    const entries = cache;
    const current = entries.get(key);
    if (current && current.until > Date.now()) return current.value;
    if (entries.size >= 32) entries.delete(entries.keys().next().value);
    const value = Promise.resolve().then(() => route().rpc(action,payload));
    entries.set(key,{value,until:Date.now()+30000});
    value.catch(() => { if (entries.get(key)?.value === value) entries.delete(key); });
    return value;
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

  // Use the home renderer's own decorative section icon, just like sales and attendance.
  class NoticeCard extends HTMLElement {
    async connectedCallback() {
      this.classList.add('oh-card','biz-card');
      this.setAttribute('role','region');
      this.setAttribute('aria-label','소상공인 공고');
      const header = element('div', null, 'oh-ov-head biz-card-head');
      const heading = element('h3', null, 'owner-ledger-title');
      const title = button('소상공인 공고', () => route().open(), 'biz-heading-button');
      title.insertAdjacentHTML('afterbegin', route().icon());
      heading.append(title);
      const all = button('전체보기 ›', () => route().open(), 'biz-all');
      all.setAttribute('aria-label','소상공인 공고 전체보기');
      header.append(heading,all);
      this.onclick=e=>{ if (!e.target.closest('button,a')) route().open(); };
      this.rows = element('div', null, 'biz-home-rows');
      this.replaceChildren(header,this.rows);
      await this.load();
    }
    async load() {
      const account = route().user(), target = this.rows;
      target.replaceChildren(element('p','공고를 불러오는 중이에요.','biz-message'));
      try {
        const {items} = await read('home');
        if (!this.isConnected || account !== route().user() || this.rows !== target) return;
        target.replaceChildren(...items.map(n => noticeRow(n, row => route().open(row.id))));
        if (!items.length) target.append(element('p','현재 게시된 공고가 없어요.','biz-message'));
      } catch {
        if (!this.isConnected || account !== route().user() || this.rows !== target) return;
        target.replaceChildren(element('p','공고를 불러오지 못했어요.','biz-message'),button('다시 시도',() => this.load(),'biz-retry'));
      }
    }
  }
  window.ManeeSupport = {
    enter(id) {
      const v = session();
      v.id = id || null;
      v.listY = 0;
      v.focusId = null;
    }
  };
  window.maneeShowLinkedNotice = async (id, stillOpen = () => true) => {
    const account = route().user();
    const {item} = await read('detail',{id});
    if (account !== route().user() || !stillOpen()) return;
    if (!item) throw Error('현재 게시 중인 공고를 찾을 수 없어요.');
    if (!await route().open(id)) throw Error('로그인 상태를 확인해 주세요.');
  };
  window.maneeOpenSupportNotices = () => route().open();

  function heartIcon() {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d','M20.1 4.9a5.1 5.1 0 0 0-7.2 0L12 5.8l-.9-.9a5.1 5.1 0 0 0-7.2 7.2L12 20.3l8.1-8.2a5.1 5.1 0 0 0 0-7.2Z');
    svg.append(path);
    return svg;
  }

  class SupportBoard extends HTMLElement {
    connectedCallback() {
      this.classList.add('biz-board');
      this.account = route().user();
      this.version = 0;
      this.paint();
    }
    disconnectedCallback() {
      clearTimeout(this.timer);
      this.version++;
    }
    live(version) {
      return this.isConnected && this.account === route().user() && version === this.version;
    }
    back() {
      if (session().id) {
        view.id=null;
        this.paint(true);
      } else route().leave();
      return true;
    }
    select(item) {
      view.listY = window.scrollY;
      view.focusId = item.id;
      view.id = item.id;
      this.paint();
      window.scrollTo(0,0);
      this.querySelector('.biz-list-back')?.focus({preventScroll:true});
    }
    paint(restore=false) {
      clearTimeout(this.timer);
      session();
      this.replaceChildren();
      this.status = element('p',null,'biz-status');
      this.status.setAttribute('role','status');
      if (view.id) {
        const back=button('‹ 공고 목록',()=>this.back(),'biz-list-back');
        this.body=element('article',null,'biz-detail');
        this.append(back,this.body,this.status);
        this.loadDetail();
      } else {
        this.controls();
        this.loadList(restore);
      }
    }
    controls() {
      const tools=element('div',null,'biz-tools');
      this.input=element('input',null,'biz-search');
      this.input.type='search';
      this.input.maxLength=120;
      this.input.placeholder='공고명 또는 기관 검색';
      this.input.setAttribute('aria-label','공고명 또는 기관 검색');
      this.input.value=view.query;
      const search=()=>{
        clearTimeout(this.timer);
        view.query=this.input.value;
        view.page=1;
        this.version++;
        this.results.replaceChildren();
        this.pager.replaceChildren();
        this.caption.textContent='검색 중이에요.';
        this.timer=setTimeout(()=>this.loadList(),220);
      };
      this.input.addEventListener('input',search);
      this.input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();clearTimeout(this.timer);this.loadList();}});
      this.savedFilter=button('즐겨찾기',()=>{
        clearTimeout(this.timer);
        view.favorites=!view.favorites; view.page=1;
        this.loadList();
      },'biz-saved-filter');
      this.savedFilter.prepend(heartIcon());
      tools.append(this.input,this.savedFilter);
      this.tabs=element('div',null,'biz-tabs');
      this.tabs.setAttribute('role','group');this.tabs.setAttribute('aria-label','공고 유형');
      for (const category of categories) this.tabs.append(button(category || '전체',()=>{
        clearTimeout(this.timer);
        view.category=category;view.page=1;this.loadList();
      }));
      this.caption=element('p',null,'biz-count');
      this.caption.setAttribute('aria-live','polite');
      this.results=element('div',null,'biz-results');
      this.pager=element('nav',null,'biz-pager');
      this.pager.setAttribute('aria-label','공고 페이지');
      this.append(tools,this.tabs,this.caption,this.results,this.pager,this.status);
    }
    favorite(item) {
      const control=button('',async()=>{
        const activeWrites=writes;
        if (activeWrites.has(item.id)) return;
        activeWrites.add(item.id);
        control.disabled=true;
        this.status.textContent='';
        try {
          const result=await route().rpc('favorite',{id:item.id,saved:!item.favorite});
          if (this.account!==route().user() || writes!==activeWrites) return;
          if (typeof result?.favorite!=='boolean') throw Error('removed');
          cache.clear();
          const current=document.querySelector('manee-support-board');
          if (current?.account===this.account) {
            if (view.id) await current.loadDetail(); else await current.loadList(false,true);
          }
        } catch {
          if (this.isConnected && this.account===route().user()) this.status.textContent='즐겨찾기를 저장하지 못했어요. 다시 시도해 주세요.';
        } finally {
          activeWrites.delete(item.id);
          control.disabled=false;
          if (this.isConnected) this.querySelectorAll('.biz-heart').forEach(b=>{if(b.dataset.id===item.id)b.disabled=false;});
        }
      },'biz-heart');
      control.append(heartIcon());
      control.dataset.id=item.id;
      control.setAttribute('aria-pressed',String(!!item.favorite));
      control.setAttribute('aria-label',item.title+' 즐겨찾기');
      control.disabled=writes.has(item.id);
      return control;
    }
    retry(target,fn) {
      target.replaceChildren(element('p','공고를 불러오지 못했어요.','biz-message'),button('다시 시도',fn,'biz-retry'));
    }
    async loadList(restore=false, keepRows=false) {
      if (!this.isConnected || view.id) return;
      const version=++this.version, v=session();
      this.savedFilter.setAttribute('aria-pressed',String(v.favorites));
      [...this.tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(categories[i]===v.category)));
      this.caption.textContent='공고를 불러오는 중이에요.';
      if (!keepRows) {this.results.replaceChildren();this.pager.replaceChildren();}
      try {
        const data=await read('list',{query:v.query.trim(),category:v.category,favorites:v.favorites,page:v.page});
        if (!this.live(version)) return;
        if (keepRows) {this.results.replaceChildren();this.pager.replaceChildren();}
        v.page=data.page;
        this.caption.textContent='공고 '+data.total.toLocaleString('ko-KR')+'건 · 최신순';
        for (const item of data.items) {
          const row=element('div',null,'biz-result'), open=noticeRow(item,n=>this.select(n));
          open.dataset.id=item.id;
          row.append(open,this.favorite(item));this.results.append(row);
        }
        if (!data.items.length) {
          const message=v.query.trim()||v.category?'조건에 맞는 공고가 없어요.':v.favorites?'즐겨찾기한 공고가 없어요.':'현재 게시된 공고가 없어요.';
          this.results.append(element('p',message,'biz-message'));
        }
        if (data.pages>1) this.pages(data.page,data.pages);
        if (restore) {
          window.scrollTo(0,v.listY);
          [...this.results.querySelectorAll('.biz-row')].find(row=>row.dataset.id===v.focusId)?.focus({preventScroll:true});
        }
      } catch {
        if (this.live(version)) {this.caption.textContent='';this.retry(this.results,()=>this.loadList(restore));}
      }
    }
    pages(page,total) {
      const move=n=>{view.page=n;this.loadList();this.scrollIntoView({block:'start'});};
      const arrow=(label,n,disabled)=>{const b=button(label,()=>move(n));b.disabled=disabled;return b;};
      this.pager.append(arrow('이전',page-1,page<=1));
      const start=Math.max(1,Math.min(page-1,total-2));
      for(let n=start;n<=Math.min(total,start+2);n++){
        const b=button(String(n),()=>move(n));b.setAttribute('aria-label',n+'페이지');
        if (n===page) b.setAttribute('aria-current','page');
        this.pager.append(b);
      }
      this.pager.append(arrow('다음',page+1,page>=total));
      if (total>5) {
        const jump=element('form',null,'biz-jump'), label=element('label','페이지 이동');
        const input=element('input');
        input.type='number';input.inputMode='numeric';input.min='1';input.max=String(total);input.required=true;input.value=String(page);
        label.append(input);
        const submit=element('button','이동');submit.type='submit';
        jump.append(label,element('span','/ '+total),submit);
        jump.onsubmit=e=>{e.preventDefault();if(input.validity.valid)move(Number(input.value));};
        this.pager.append(jump);
      }
    }
    async loadDetail() {
      const version=++this.version, id=view.id;
      this.body.replaceChildren(element('p','공고를 불러오는 중이에요.','biz-message'));
      try {
        const {item}=await read('detail',{id});
        if (!this.live(version)) return;
        this.body.replaceChildren();
        if (!item) {this.body.append(element('p','현재 게시 중인 공고를 찾을 수 없어요.','biz-message')); return;}
        const footer=element('footer',null,'biz-footer');
        detail(item,this.body,footer);
        this.body.querySelector('.biz-detail-head').append(this.favorite(item));
        this.body.append(footer);
      } catch { if(this.live(version)) this.retry(this.body,()=>this.loadDetail()); }
    }
  }
  customElements.define('manee-notice-card',NoticeCard);
  customElements.define('manee-support-board',SupportBoard);
})();
