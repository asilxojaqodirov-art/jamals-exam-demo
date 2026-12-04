export async function users(body, groups, staffRpc, ui) {
  const {element,action,rows}=ui;
  const choices=['Student','Teacher','Proctor','Admin'];
  const labels={Proctor:'Staff'};
  const subjects=['Reading','Writing','Math'];
  const items=await staffRpc('user_directory');
  const names=new Map(groups.map(group=>[group.id,group.name]));
  const labelField=(parent,label,tag='input')=>element(tag,null,element('label',label+' ',parent));
  function select(parent,label,options,empty) {
    const field=labelField(parent,label,'select');
    if (empty) element('option',empty,field).value='';
    for (const [value,text] of options) element('option',text,field).value=value;
    return field;
  }
  const create=element('details',null,body);
  element('summary','Add a user',create);
  const editor=element('div',null,create);
  const filters=element('div',null,body);
  filters.className='row';
  const search=labelField(filters,'Name');
  search.type='search';
  const kinds=choices.map(kind=>[kind,labels[kind]??kind]);
  const groupChoices=groups.map(group=>[group.id,group.name+' · '+group.track]);
  const roles=select(filters,'Role',kinds,'All roles');
  const groupFilter=select(filters,'Group',groupChoices,'All groups');
  const level=select(filters,'Level',['Bootcamp','Pre-SAT','Advanced'].map(x=>[x,x]),'All levels');
  const subject=select(filters,'Subject',subjects.map(x=>[x,x]),'All subjects');
  if(items.some(item=>item.staging_test)){
    action('Remove all [TEST] students',body,async()=>{
      if(!window.confirm('Remove the tagged staging students from the active roster?'))return;
      await staffRpc('remove_test_fixtures',{p_kind:'students'});
      items.splice(0,items.length,...await staffRpc('user_directory'));
      update();
    });
  }
  const result=element('div',null,body);
  function displayForm(item) {
    editor.replaceChildren();
    const fields=element('div',null,editor);
    fields.className='editor-fields';
    const name=labelField(fields,'Name');
    name.value=item?.name??'';
    const kind=select(fields,'Role',kinds);
    kind.value=item?.kind??'Student';
    kind.disabled=Boolean(item);
    const email=labelField(fields,'Confirmed login email');
    email.type='email';
    const group=select(fields,'Groups',groupChoices);
    const assignments=element('fieldset',null,fields);
    element('legend','Teacher groups',assignments);
    const ticks=groupChoices.map(([id,text])=>{
      const row=element('label',null,assignments);
      row.className='group-check';
      const box=element('input',null,row);
      Object.assign(box,{type:'checkbox',value:id,checked:item?.groups?.includes(id)??false});
      element('span',text,row);
      return box;
    });
    const subject=select(fields,'Subjects',subjects.map(x=>[x,x]));
    subject.multiple=true;
    const hint=element('p',null,editor);
    function toggle(){
      const teacher=kind.value==='Teacher', student=kind.value==='Student';
      group.parentElement.hidden=!student;
      assignments.hidden=!teacher;
      subject.parentElement.hidden=!teacher;
      email.parentElement.hidden=student||Boolean(item);
      hint.textContent=student?'The selected group determines the level.':teacher?'Select the teacher’s groups and subjects.':'';
    }
    kind.onchange=toggle;
    toggle();
    if(item){
      for(const option of group.options) option.selected=item.groups?.includes(option.value)??false;
      for(const option of subject.options) option.selected=item.subjects?.includes(option.value)??false;
    }
    action(item?'Save user':'Add user',editor,async()=>{
      await staffRpc('save_user',{p_id:item?.id??null,p_kind:kind.value,p_name:name.value,
        p_email:email.value||null,p_groups:kind.value==='Teacher'?ticks.filter(tick=>tick.checked).map(tick=>tick.value):[...group.selectedOptions].map(o=>o.value),
        p_subjects:[...subject.selectedOptions].map(o=>o.value)});
      const fresh=await staffRpc('user_directory');
      items.splice(0,items.length,...fresh);
      displayForm();
      create.open=false;
      update();
    });
  }
  function update(){
    result.replaceChildren();
    const filtered=items.filter(item=>
      item.name.toLowerCase().includes(search.value.trim().toLowerCase()) &&
      (!roles.value||item.kind===roles.value) && (!groupFilter.value||item.groups?.includes(groupFilter.value)) &&
      (!level.value||item.level===level.value||item.groups?.some(id=>groups.find(g=>g.id===id)?.track===level.value)) &&
      (!subject.value||item.subjects?.includes(subject.value)));
    rows(result,['Name','Role','Groups','Level','Subjects','Status','Actions'],filtered.map(item=>{
      const actions=element('div');
      actions.className='row';
      action('Edit',actions,()=>{create.open=true;displayForm(item);create.scrollIntoView({block:'nearest'});});
      action(item.banned?'Unban':'Ban',actions,async()=>{
        const reason=window.prompt('Reason for '+(item.banned?'unbanning ':'banning ')+item.name);
        if (!reason?.trim()) return;
        await staffRpc('user_ban',{p_id:item.id,p_kind:item.kind,p_banned:!item.banned,p_reason:reason.trim()});
        item.banned=!item.banned;
        update();
      });
      return [item.name,labels[item.kind]??item.kind,item.groups?.map(id=>names.get(id)).filter(Boolean).join(', '),
        item.level,item.subjects?.join(', '),item.banned?'Banned':'Active',actions];
    }));
  }
  filters.oninput=update;
  displayForm();
  update();
}
