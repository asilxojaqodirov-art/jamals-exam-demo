export async function dataManagement(body, staffRpc, ui) {
  const {element,action,rows}=ui;
  const intro=element('p','Choose specific students or staff, or clear exam activity. Deletions are permanent. Your account is protected.',body);
  intro.className='muted';
  const toolbar=element('div',null,body);toolbar.className='row';
  const category=element('select',null,toolbar);
  for(const [value,label] of [['students','Students'],['staff','Staff accounts'],['groups','Test groups']]){
    const option=element('option',label,category);option.value=value;
  }
  category.value='students';
  const search=element('input',null,toolbar);search.type='search';search.placeholder='Filter by name or email';
  const bulk=element('div',null,body);bulk.className='row';
  const listing=element('div',null,body);
  let records=[];
  const selected=new Set();
  const label=()=>category.value==='staff'?'staff accounts':category.value==='groups'?'tagged test groups':'students';
  const originalIntro=intro.textContent;
  let revision=0;
  async function refresh(){
    const request=++revision;
    const kind=category.value;
    const groups=kind==='groups';
    intro.textContent=groups?'Preview only. No groups or related records will be deleted.':originalIntro;
    selected.clear();
    records=[];
    search.value='';
    search.hidden=groups;
    search.disabled=true;
    bulk.replaceChildren();
    listing.replaceChildren();
    if(groups) action('Refresh preview',bulk,refresh).disabled=true;
    const status=element('p','Loading…',listing);
    status.setAttribute('role','status');
    try {
      const result=groups
        ? await staffRpc('test_fixture_groups',{p_action:'list'})
        : await staffRpc('data_management',{p_action:'list',p_kind:kind,p_ids:[]});
      if(request!==revision)return;
      if(!Array.isArray(result) || (groups && result.some(item=>!item?.id || !item.name)))throw Error();
      records=result;
      search.disabled=groups;
      render();
    } catch {
      if(request!==revision)return;
      listing.replaceChildren();
      bulk.replaceChildren();
      element('p',groups?'Preview unavailable. No changes were made.':'Unable to load records.',listing);
      action('Retry',bulk,refresh);
    }
  }
  function render(){
    bulk.replaceChildren();listing.replaceChildren();
    if(category.value==='groups'){
      action('Refresh preview',bulk,refresh);
      element('h3',records.length===0?'No tagged test groups found':
        records.length+' tagged test group'+(records.length===1?'':'s')+' in scope',listing);
      element('p','Only explicitly tagged groups appear here. A [TEST] name alone does not qualify.',listing);
      if(records.length){
        rows(listing,['Group name','Group ID'],records.map(item=>[item.name,item.id]));
        element('h3','Related records not verified',listing);
        element('p','Cleanup could also affect rosters, staff and teacher assignments, schedules, exams, question banks, questions, codes, attempts, accommodations, device requests, evidence and leaderboards.',listing);
        element('p','This list cannot confirm record counts, active exams or shared bank use. Deletion is unavailable here.',listing);
      }
      return;
    }
    const all=action('Select all visible '+label(),bulk,()=>{
      for(const item of filtered())if(!item.protected)selected.add(item.id);
      render();
    });all.className='secondary';
    const none=action('Clear selection',bulk,()=>{selected.clear();render();});none.className='secondary';
    if(category.value==='students'){
      const del=action('Delete selected students',bulk,async()=>{
        const ids=[...selected];if(!ids.length)throw Error('Select at least one student.');
        if(!window.confirm(`Permanently delete ${ids.length} selected student roster record(s) and their related exam activity?`))return;
        await staffRpc('data_management',{p_action:'delete_students',p_kind:'students',p_ids:ids});
        selected.clear();await refresh();
      });del.className='danger';
      action('Clear all exam activity',bulk,async()=>{
        if(!window.confirm('Permanently remove ALL exam attempts, answers, scores, evidence, device requests, attendance codes, and leaderboard history? Student rosters, exams, groups, and staff remain.'))return;
        await staffRpc('data_management',{p_action:'clear_activity',p_kind:'',p_ids:[]});
        await refresh();
      }).className='danger';
    } else {
      const del=action('Permanently delete selected staff accounts',bulk,async()=>{
        const ids=[...selected];if(!ids.length)throw Error('Select at least one staff account.');
        if(!window.confirm(`Permanently delete ${ids.length} selected staff login account(s)? Your protected account cannot be deleted.`))return;
        await staffRpc('data_management',{p_action:'delete_staff',p_kind:'staff',p_ids:ids});
        selected.clear();await refresh();
      });del.className='danger';
    }
    const visible=filtered();
    if(!visible.length){element('p','No matching records.',listing);return;}
    rows(listing,['Select','Name','Role / group','Email','Status'],visible.map(item=>{
      const cell=element('label');cell.className='select-cell';
      const box=element('input',null,cell);box.type='checkbox';box.checked=selected.has(item.id);box.disabled=Boolean(item.protected);
      box.setAttribute('aria-label','Select '+item.name);
      box.onchange=()=>{box.checked?selected.add(item.id):selected.delete(item.id);render();};
      return [cell,item.name,item.kind==='Student'?item.group:item.kind,item.email??'',item.protected?'Protected':'Active'];
    }));
  }
  function filtered(){const query=search.value.trim().toLowerCase();return records.filter(r=>!query||`${r.name} ${r.email??''} ${r.group??''}`.toLowerCase().includes(query));}
  category.onchange=refresh;search.oninput=render;
  await refresh();
}
