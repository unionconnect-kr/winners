/* The HQ preview and the app use this same image carousel. */
(()=>{
  if(customElements.get('manee-popup-gallery'))return;
  const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
  const control=(label,text,click)=>{const b=make('button','mw-control',text);b.type='button';b.setAttribute('aria-label',label);b.onclick=click;return b;};
  class Gallery extends HTMLElement{
    constructor(){
      super();this.items=[];this.position=0;this.playing=!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.touched=false;this.startX=null;this.skipUntil=0;this.onVisible=()=>this.schedule();
    }
    connectedCallback(){
      if(!this.frame){
        this.setAttribute('role','group');this.setAttribute('aria-label','팝업 이미지');
        this.frame=make('div','mw-image');this.image=make('img','');this.frame.append(this.image);
        this.link=control('연결된 화면 열기','',()=>{if(Date.now()>this.skipUntil)this.onActivate?.(this.items[this.position]);});
        this.link.className='mw-image-link';this.frame.append(this.link);
        this.controls=make('div','mw-controls');
        this.previous=control('이전 이미지','‹',()=>this.go(this.position-1));
        this.count=make('span','mw-count');
        this.next=control('다음 이미지','›',()=>this.go(this.position+1));
        this.play=control('자동 넘김 일시정지','',()=>{this.playing=!this.playing;this.paint();});
        this.controls.append(this.previous,this.count,this.next,this.play);this.append(this.frame,this.controls);
        this.image.onerror=()=>{this.frame.classList.add('mw-failed');};
        this.image.onload=()=>{this.frame.classList.remove('mw-failed');};
        this.addEventListener('keydown',e=>{if(this.items.length<2)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();this.go(this.position+(e.key==='ArrowLeft'?-1:1));}});
        this.frame.addEventListener('touchstart',e=>{const t=e.touches[0];this.startX=[t.clientX,t.clientY];this.touched=true;this.schedule();},{passive:true});
        this.frame.addEventListener('touchend',e=>{const t=e.changedTouches[0],s=this.startX;
          if(s&&Math.abs(t.clientX-s[0])>40&&Math.abs(t.clientX-s[0])>Math.abs(t.clientY-s[1])&&this.items.length>1){
            this.skipUntil=Date.now()+550;this.go(this.position+(t.clientX<s[0]?1:-1));}
          this.startX=null;this.touched=false;this.schedule();
        },{passive:true});
        this.frame.addEventListener('touchcancel',()=>{this.touched=false;this.startX=null;this.schedule();});
        this.addEventListener('focusin',e=>{if(e.target!==this.play&&this.playing){this.playing=false;this.paint();}});
      }
      document.addEventListener('visibilitychange',this.onVisible);this.paint();
    }
    disconnectedCallback(){clearTimeout(this.timer);document.removeEventListener('visibilitychange',this.onVisible);}
    setSlides(rows,position=0){this.items=rows.slice(0,4);this.position=Math.max(0,Math.min(position,this.items.length-1));this.paint();}
    go(index){if(!this.items.length)return;this.position=(index+this.items.length)%this.items.length;this.paint();}
    paint(){
      if(!this.frame)return;
      const row=this.items[this.position];this.frame.hidden=!row;this.controls.hidden=this.items.length<2;
      if(row){
        if(this.image.getAttribute('src')!==row.url){this.frame.classList.remove('mw-failed');this.image.src=row.url;}
        this.image.alt=row.alt;this.link.hidden=!row.destination||row.destination.type==='none';
        this.link.setAttribute('aria-label',(row.alt||'팝업')+' · 연결된 화면 열기');
        this.count.textContent=(this.position+1)+' / '+this.items.length;
      }
      this.play.textContent=this.playing?'일시정지':'자동 재생';this.play.setAttribute('aria-label',this.playing?'자동 넘김 일시정지':'자동 넘김 재생');
      this.schedule();
    }
    schedule(){clearTimeout(this.timer);if(this.isConnected&&this.items.length>1&&this.playing&&!this.touched&&!document.hidden)this.timer=setTimeout(()=>this.go(this.position+1),5000);}
  }
  customElements.define('manee-popup-gallery',Gallery);
})();
