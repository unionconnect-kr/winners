  async function openMemberNoticeDestination(dest,stillCurrent){
    const uid=state.authProfile?.user_id;
    const live=()=>!!uid&&state.authProfile?.user_id===uid&&(!stillCurrent||stillCurrent());
    if(!live())throw Error('로그인 상태를 확인해 주세요.');
    if(dest.type==='government_notice'){
      await window.maneeShowLinkedNotice(dest.id,live);return;
    }
    if(dest.type==='government'){
      if(!await window.maneeSupportRoute.open())throw Error('정부지원 화면을 열 수 없어요.');
      return;
    }
    const sections={home:'dashboard',sales:'sales',schedule:'schedule',operations:'checklist',announcements:'announce'};
    if(!Object.hasOwn(sections,dest.type))throw Error('연결된 화면을 확인할 수 없어요.');
    if(state.role==='storeOwner'){
      if(!window.maneeSupportOwnerNavigation)throw Error('홈 화면을 불러온 뒤 다시 열어 주세요.');
      window.maneeSupportOwnerNavigation(sections[dest.type],undefined,dest.type==='schedule'?'calendar':undefined);return;
    }
    if(state.role==='landing'&&state.landingMode==='auth-account'&&dest.type==='home'){
      state.supportMemberView=null;render();window.scrollTo(0,0);return;
    }
    if(state.role!=='staff')throw Error('매장에 연결된 계정에서 열 수 있는 화면이에요.');
    if(state.staffView==='salesReport')throw Error('작성 중인 매출보고를 마친 뒤 이 알림을 다시 열어 주세요.');
    if(dest.type==='sales')await r135LoadManager();
    if(!live())return;
    const person=state.crew.find(p=>p.id===state.myCrewId);
    if(!person)throw Error('현재 매장 연결을 확인해 주세요.');
    if(dest.type==='sales'&&!(r135Scoped()?(r135Cap('viewSales')||r135Cap('salesWrite')):person.salesAccess))throw Error('현재 계정에 매출 조회 권한이 없어요.');
    const managerNotice=dest.type==='announcements'&&person.isManager;
    const tab=managerNotice?'checklist':({home:'home',sales:'sales',schedule:'schedule',operations:'checklist',announcements:'announcements'})[dest.type];
    state.supportMemberView=null;
    if(managerNotice)state.teamTab='ann';else if(dest.type==='operations')state.teamTab='check';
    if(state.staffView===tab){state.teamPage=null;state.teamProfile=null;render();}
    else await goToStaffTab(tab);
    if(live()&&state.staffView!==tab)throw Error('화면을 열 수 없어요. 매장 연결과 권한을 확인해 주세요.');
    if(live())window.scrollTo(0,0);
  }
