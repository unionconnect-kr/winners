// In-memory service for browser tests only.
window.fakeSupport = function (items) {
  let member = 'owner-a';
  const saved = new Map(), failures = new Set(), delays = new Map();
  return {
    failures, delays, user:()=>member, use:id=>{member=id;},
    async rpc(action,p={}) {
      const uid=member;
      if(!saved.has(uid))saved.set(uid,new Set());
      const fav=saved.get(uid);
      if(delays.has(p.query))await new Promise(r=>setTimeout(r,delays.get(p.query)));
      if(failures.delete(action))throw Error('fixture failure');
      if(action==='detail'||action==='favorite'){
        const item=items.find(n=>n.id===p.id||n.aliases.includes(p.id));
        if(!item)return {item:null};
        if(action==='favorite'){if(p.saved)fav.add(item.id);else fav.delete(item.id);return {id:item.id,favorite:p.saved};}
        return {item:{...item,favorite:fav.has(item.id)}};
      }
      const filtered=items.filter(n=>(!p.query||[n.title,n.agency].some(v=>v.includes(p.query)))&&(!p.category||p.category===n.category)&&(!p.favorites||fav.has(n.id)));
      const size=action==='home'?3:10,total=filtered.length,pages=Math.max(1,Math.ceil(total/size)),page=Math.min(p.page||1,pages);
      return {items:filtered.slice((page-1)*size,page*size).map(n=>({...n,favorite:fav.has(n.id)})),total,pages,page};
    }
  };
};
