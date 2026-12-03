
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
  function appendText(node,line){
    for(const part of line.split(/(https?:\/\/[^\s<>"']+)/g)){
      if(!/^https?:\/\//i.test(part)){node.append(document.createTextNode(part));continue;}
      let address=part.replace(/[.,;]+$/,'');
      while(address.endsWith(')')&&address.split(')').length>address.split('(').length)address=address.slice(0,-1);
      try{
        const url=new URL(address),link=el('a',address);link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
        node.append(link,document.createTextNode(part.slice(address.length)));
      }catch{node.append(document.createTextNode(part));}
    }
  }
  function content(text){
    const box=el('div',null,'biz-copy');
    for(const paragraph of text.split(/\n\s*\n/)){
      let prose=null,list=null;
      for(const line of paragraph.split('\n').map(s=>s.trim()).filter(Boolean)){
        const bullet=line.match(/^[-•▪]\s+(.+)$/);
        if(bullet){
          if(!list){list=el('ul');box.append(list);}
          const item=el('li');appendText(item,bullet[1]);list.append(item);prose=null;
        }else{
          list=null;
          if(!prose){prose=el('p');box.append(prose);}else prose.append(el('br'));
          appendText(prose,line);
        }
      }
    }
    return box;
  }
  function addDetail(dlg,item){
    dlg.append(el('small',item.source_category||item.category),el('h3',item.title));
    if(item.posted)dlg.append(el('small',item.posted.slice(0,10)));
    const rows=el('dl',null,'biz-facts');
    function row(label,value){
      if(!value)return;
      const group=el('div'),dd=el('dd');dd.append(content(value));group.append(el('dt',label),dd);rows.append(group);
    }
    row('소관부처·지자체',item.authority);
    if(item.operating_agency)row('사업수행기관',item.operating_agency);
    else if(item.agency!==item.authority)row('담당 기관',item.agency);
    row('신청기간',item.period||'원문에서 확인');row('지원 대상',item.target);row('대출 구분',item.loan_type);
    row('사업개요',item.body||'원문에서 확인');row('신청방법',item.method);dlg.append(rows);
    for(const id of new Set([item.id,...(item.aliases||[])])){
      let url,label;
      if(/^PBLN_\d+$/.test(id)){url='https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+id;label='기업마당';}
      else if(/^OLS_\d+$/.test(id)){url='https://ols.semas.or.kr/ols/man/SMAN052M/page.do?bbsTypeCd=01&bltwtrSeq='+id.slice(4);label='소진공 정책자금';}
      else continue;
      const anchor=el('a',label+' 원문 보기 ↗','biz-source');anchor.href=url;anchor.target='_blank';anchor.rel='noopener noreferrer';dlg.append(anchor);
    }
  }
  function openBoard(data,first) {
    const dlg=el('dialog',null,'biz-sheet');
    document.body.append(dlg);
    dlg.addEventListener('close',()=>dlg.remove(),{once:true});
    let filter='전체';
    function paint(item) {
      dlg.replaceChildren(button(item?'‹ 목록':'닫기',()=>item?paint():dlg.close()),el('h2',item?'공고 상세':'소상공인 공고'));
      if(item) {
        addDetail(dlg,item);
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
