export function ranking(parent, entries, ownId) {
  const add=(tag,value,host=parent)=>{
    const node=document.createElement(tag);
    if (value != null) node.textContent=value;
    host.append(node);
    return node;
  };
  const score=value=>value==null?'—':Number(value).toFixed(1)+'%';
  const initials=name=>String(name).trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  function participant(entry,node) {
    node.dataset.rank=entry.rank;
    const avatar=add('span',initials(entry.name),node);
    avatar.className='rank-avatar';
    avatar.setAttribute('aria-hidden','true');
    const label=add('span',null,node);
    add('strong',entry.name,label);
    add('small','Reading '+score(entry.reading)+' · Writing '+score(entry.writing)+' · Math '+score(entry.math),label);
    add('small',[entry.result,entry.finished_at && new Date(entry.finished_at).toLocaleString('en-GB',{timeZone:'Asia/Tashkent'})]
      .filter(Boolean).join(' · '),label);
    return add('strong',score(entry.total),node);
  }
  const podium=add('div');
  podium.className='rank-podium';
  const podiumItems=entries.slice(0,3);
  podium.style.setProperty('--places',podiumItems.length);
  for(const entry of podiumItems){
    const place=add('div',null,podium);
    place.className='rank-medal';
    add('b','No. '+entry.rank,place);
    const total=participant(entry,place);
    if (entry.total != null && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const start=performance.now();
      const tick=now=>{
        if (!total.isConnected) return;
        const fraction=Math.min(1,(now-start)/550);
        total.textContent=score(Number(entry.total)*fraction);
        if (fraction<1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }
  const list=add('ol');
  list.className='rank-list';
  for(const entry of entries.slice(3)){
    const row=add('li',null,list);
    add('b',entry.rank,row);
    participant(entry,row);
    const bar=add('progress',null,row);
    Object.assign(bar,{max:100,value:Number(entry.total)||0});
    bar.setAttribute('aria-label',entry.name+' score');
  }
  const own=ownId && entries.find(row=>row.attempt_id===ownId);
  if (own) {
    const pinned=add('div',null);
    pinned.className='rank-own';
    add('b','You · No. '+own.rank,pinned);
    participant(own,pinned);
  }
}
