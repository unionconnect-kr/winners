
(() => {
  if (window.MANEE_CONFIG?.environment !== 'staging' || window.MANEE_CONFIG?.projectRef !== 'obpkzecgswnfuyhwvncd') return;
  let inflight, cached, at=0;
  async function feed() {
    if (cached && Date.now()-at < 60000) return cached;
    if (!inflight) inflight = window.maneeReadBizinfo().then(({data,error})=>{
      if(error || !Array.isArray(data?.items)) throw Error('공고를 불러오지 못했어요.');
      at=Date.now(); cached=data; return data;
    }).finally(()=>{inflight=null;});
    return inflight;
  }
  function el(tag,text,cls) {
    const n=document.createElement(tag);
    if(text) n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  function button(text,fn) {
    const btn=el('button',text); btn.type='button'; btn.onclick=fn;return btn;
  }
  function openBoard(data,first) {
    const dlg=el('dialog',null,'biz-sheet');
    document.body.append(dlg);
    dlg.addEventListener('close',()=>dlg.remove(),{once:true});
    let filter='전체';
    function paint(item) {
      dlg.replaceChildren(button(item?'‹ 목록':'닫기',()=>item?paint():dlg.close()),el('h2',item?'공고 상세':'소상공인 공고'));
      if(item) {
        dlg.append(el('small',item.category),el('h3',item.title),el('p',item.agency));
        for (const [label,value] of [['신청 기간',item.period],['지원 대상',item.target],['접수 방법',item.method],['공고 내용',item.body]]) {
          if(value) dlg.append(el('h4',label),el('p',value));
        }
        if(/^PBLN_[0-9]+$/.test(item.id)){
          const link=el('a','공식 공고 원문 보기 ↗','biz-source');
          link.href='https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+item.id;link.target='_blank';link.rel='noopener noreferrer';dlg.append(link);
        }
      } else {
        const nav=el('nav');
        for(const name of ['전체','정책자금·대출','지원사업']){
          const b=button(name,()=>{filter=name;paint();});b.setAttribute('aria-pressed',String(name===filter));nav.append(b);
        }
        dlg.append(nav);
        const filtered=data.items.filter(x=>filter==='전체'||x.category===filter);
        if(!filtered.length)dlg.append(el('p',data.state==='waiting_key'?'기업마당 연동을 준비하고 있어요.':'표시할 공고가 없어요.'));
        for(const n of filtered){
          const b=button('',()=>paint(n));b.className='biz-row';b.append(el('small',n.category),el('strong',n.title),el('span',[n.agency,n.period].filter(Boolean).join(' · ')));dlg.append(b);
        }
      }
      dlg.scrollTop=0;
    }
    paint(first);dlg.showModal();
  }
  class NoticeCard extends HTMLElement {
    async connectedCallback(){
      this.className='biz-card';
      const all=button('전체보기 ›',()=>this.show());
      this.replaceChildren(el('b','소상공인 공고'),all);
      try{
        const d=await feed();if(!this.isConnected)return;
        const first=d.items[0];
        this.append(first?button(first.title,()=>openBoard(d,first)):el('span',d.state==='waiting_key'?'기업마당 연동 준비 중':'현재 등록된 공고가 없어요.'));
      } catch {if(this.isConnected)this.append(el('span','공고를 불러오지 못했어요.'));}
    }
    async show(){try{openBoard(await feed());}catch{this.querySelector('span')?.remove();this.append(el('span','공고를 불러오지 못했어요. 다시 시도해 주세요.'));}}
  }
  customElements.define('manee-notice-card',NoticeCard);
})();