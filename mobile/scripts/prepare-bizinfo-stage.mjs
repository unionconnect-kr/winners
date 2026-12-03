import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
const cfg=readFileSync('www/app-config.js','utf8');
if(!cfg.includes('obpkzecgswnfuyhwvncd') || cfg.includes('bhwuuxcrzxespkjlmqxr'))throw Error('Staging required');
let html=readFileSync('www/index.html','utf8');
function once(anchor,after){if(html.split(anchor).length!==2)throw Error('Missing or ambiguous anchor: '+anchor);html=html.replace(anchor,()=>after);}

once('function renderOwnerHome(){',`function supportHomeCard(){return '<manee-notice-card></manee-notice-card>';}
  function supportManager(){return state.role==='staff'&&state.crew.some(person=>person.id===state.myCrewId&&person.isManager);}
  window.maneeSupportRoute={
    user:()=>state.authProfile?.user_id||null,
    rpc:async(action,data={})=>{
      const response=await db.rpc('staging_support_board',{p_action:action,p_data:data});
      if(response.error)throw Error('공고를 불러오지 못했어요.');
      return response.data;
    },
    icon:()=>ownerSectionIcon('megaphone','blue'),
    open:id=>{
      if(!state.authProfile?.user_id)return false;
      if(state.role==='storeOwner'){window.maneeSupportOwnerNavigation('government',id);return true;}
      if(supportManager()){
        const uid=state.authProfile.user_id;
        const previous={view:state.staffView,tab:state.teamTab};
        const show=()=>{
          if(state.authProfile?.user_id!==uid||!supportManager()||state.staffView!=='checklist')return false;
          if(state.teamTab!=='government')state.supportManagerReturn=previous;
          state.teamTab='government';window.ManeeSupport.enter(id);render();window.scrollTo(0,0);return true;
        };
        return state.staffView==='checklist'?show():goToStaffTab('checklist').then(show);
      }
      if(state.role!=='staff' && !(state.role==='landing'&&state.landingMode==='auth-account'))return false;
      state.supportMemberView={user:state.authProfile.user_id,role:state.role};
      window.ManeeSupport.enter(id);render();window.scrollTo(0,0);return true;
    },
    leave:()=>{
      if(state.role==='storeOwner')window.maneeSupportOwnerNavigation(state.supportPreviousOwnerSection||'dashboard');
      else if(supportManager()&&!state.supportMemberView){
        const previous=state.supportManagerReturn||{view:'checklist',tab:'check'};
        state.teamTab=previous.tab||'check';
        if(previous.view===state.staffView)render();else void goToStaffTab(previous.view);
      } else {state.supportMemberView=null;render();}
    }
  };
  function renderOwnerHome(){`);
once('html+=renderOwnerWork();', "html+=renderOwnerWork();html+=supportHomeCard();");
once('if(view==="home") html+=teamHome(person);','if(view==="home") html+=teamHome(person)+(mgr?supportHomeCard():"");');
once('[["check","체크리스트"],["res","예약"],["exp","지출"],["ann","공지"]]', '[["check","체크리스트"],["res","예약"],["exp","지출"],["government","정부지원"],["ann","공지"]]');
once('else if(tab==="ann") html+=renderAnnouncementsList(person);','else if(tab==="government"&&mgr) html+="<manee-support-board></manee-support-board>"; else if(tab==="ann") html+=renderAnnouncementsList(person);');
once('const tab=btn.getAttribute("data-team-tab");',`const tab=btn.getAttribute("data-team-tab");
      if(tab==='government'&&supportManager()){
        if(state.teamTab!=='government')state.supportManagerReturn={view:state.staffView,tab:state.teamTab||'check'};
        window.ManeeSupport.enter();
      }`);
once("['checklist','announce','reservations'].includes(state.section)", "['checklist','government','announce','reservations'].includes(state.section)");
once("+ownerRouteButton('공지','announce',null,state.section==='announce')", "+ownerRouteButton('정부지원','government',null,state.section==='government')+ownerRouteButton('공지','announce',null,state.section==='announce')");
once("if(state.section==='announce') return html+renderSector4Notices();", "if(state.section==='government') return html+'<manee-support-board></manee-support-board>';\n    if(state.section==='announce') return html+renderSector4Notices();");
once("!['dashboard','more','alerts'].includes(section)", "!['dashboard','more','alerts','government'].includes(section)");
once("app.querySelectorAll('[data-owner-route]').forEach(button=>button.addEventListener('click',()=>{","const navigateOwnerButton=button=>{");
once('state.showFixedPanel=false;state.section=button.dataset.ownerRoute;',`if(button.dataset.ownerRoute==='government'){
          if(state.section!=='government')state.supportPreviousOwnerSection=['dashboard','checklist','reservations','announce','alerts','more'].includes(state.section)?state.section:'dashboard';
          window.ManeeSupport.enter(button.dataset.supportId);
        }
        state.showFixedPanel=false;state.section=button.dataset.ownerRoute;`);
once("    }));\n    const selector=document.getElementById('owner-store-select');",`    };
    app.querySelectorAll('[data-owner-route]').forEach(button=>button.addEventListener('click',()=>navigateOwnerButton(button)));
    window.maneeSupportOwnerNavigation=(section,id,tab)=>navigateOwnerButton({dataset:{ownerRoute:section,supportId:id,ownerTab:tab}});
    const selector=document.getElementById('owner-store-select');`);
once('if(tryMonthlyCostRoute())return;',`if(state.supportMemberView){
      const v=state.supportMemberView;
      if(v.user===state.authProfile?.user_id && v.role===state.role && (state.role==='staff'||(state.role==='landing'&&state.landingMode==='auth-account'))){
        app.classList.remove('has-bottom-nav');
        app.innerHTML='<main class="biz-member-page"><button class="biz-leave" type="button">‹ 이전 화면</button><h2>정부지원</h2><manee-support-board></manee-support-board></main>';
        app.querySelector('.biz-leave').onclick=window.maneeSupportRoute.leave;
        return;
      }
      state.supportMemberView=null;
    }
    if(tryMonthlyCostRoute())return;`);
once("window.MANEE_HANDLE_BACK=()=>{const sheet=", "window.MANEE_HANDLE_BACK=()=>{const support=app.querySelector('manee-support-board');if(support&&!document.querySelector('dialog[open], [aria-modal=true]'))return support.back();const sheet=");
once('</body>','<script src="bizinfo-stage.js"></script></body>');
once('</head>','<link rel="stylesheet" href="bizinfo-stage.css"><link rel="stylesheet" href="payroll-time-fields.css"></head>');
writeFileSync('www/index.html',html);
for(const ext of ['js','css'])copyFileSync('src/bizinfo-stage.'+ext,'www/bizinfo-stage.'+ext);
copyFileSync('src/payroll-time-fields.css','www/payroll-time-fields.css');
await import('./prepare-member-notices.mjs');
