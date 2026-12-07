export async function dataManagement(body, staffRpc, ui) {
  const {element,action,rows}=ui;
  const intro=element('p','Choose specific students or staff, or clear exam activity. Deletions are permanent. Your account is protected.',body);
  intro.className='muted';
  const toolbar=element('div',null,body);toolbar.className='row';
  const category=element('select',null,toolbar);
  for(const [value,label] of [['students','Students'],['staff','Staff accounts'],['groups','Test groups']]){
    const option=element('option',label,category);option.value=value;
  }
  const search=element('input',null,toolbar);search.type='search';search.placeholder='Filter by name or email';
  const bulk=element('div',null,body);bulk.className='row';
  const listing=element('div',null,body);
  let records=[];
  const selected=new Set();
  const label=()=>category.value==='staff'?'staff accounts':category.value==='groups'?'tagged test groups':'students';
  async function refresh(){
    if(category.value==='groups'){
      records=await staffRpc('test_fixture_groups',{p_action:'list'});
    } else records=await staffRpc('data_management',{p_action:'list',p_kind:category.value,p_ids:[]});
    selected.clear();render();
  }
  function render(){
    bulk.replaceChildren();listing.replaceChildren();
    const all=action('Select all visible '+label(),bulk,()=>{
      for(const item of filtered())if(!item.protected)selected.add(item.id);
      render();
    });all.className='secondary';
    const none=action('Clear selection',bulk,()=>{selected.clear();render();});none.className='secondary';
    if(category.value==='groups'){
      action('Delete all tagged test groups',bulk,async()=>{
        const count=records.length;if(!count)throw Error('There are no tagged test groups to delete.');
        if(!window.confirm(`Permanently delete all ${count} tagged test groups and their associated test-only data? Ordinary groups will not be touched.`))return;
        await staffRpc('test_fixture_groups',{p_action:'delete'});await refresh();
      }).className='danger';
    } else if(category.value==='students'){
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
