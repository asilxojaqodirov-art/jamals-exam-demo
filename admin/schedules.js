const field=(element,parent,name,type='select')=>{
  const input=element(type==='select'?'select':'input',null,element('label',name+' ',parent));
  if(type!=='select')input.type=type;
  return input;
};
export async function schedules(parent,rpc,{element,action,rows},{exam='',group='',role,changed}) {
  const data=await rpc('schedules');
  const controls=element('article',null,parent);controls.className='schedule-form';
  element('h3','Schedule an exam',controls);
  element('p','Dates and times apply only to the selected exam and group. Time zone: Asia/Tashkent.',controls);
  const grid=element('div',null,controls);grid.className='editor-fields';
  const examSelect=field(element,grid,'Select Exam');
  for(const item of data.exams)element('option',item.title,examSelect).value=item.id;
  const groupSelect=field(element,grid,'Select Group');
  for(const item of data.groups)element('option',item.name,groupSelect).value=item.id;
  if(data.exams.some(e=>e.id===exam))examSelect.value=exam;
  if(data.groups.some(g=>g.id===group))groupSelect.value=group;
  const date=field(element,grid,'Date','date');
  const time=field(element,grid,'Time','time');time.value='09:00';
  const feedback=element('p',null,controls);feedback.setAttribute('role','status');
  const list=element('section',null,parent);
  const filters=element('div',null,list);filters.className='row';
  const filter=field(element,filters,'Show exam');
  element('option','All exams',filter).value='';
  for(const item of data.exams)element('option',item.title,filter).value=item.id;
  filter.value=examSelect.value===exam?exam:'';
  const output=element('div',null,list);
  const reload=async()=>{data.rows=(await rpc('schedules')).rows;await changed();render();};
  async function save(bank,groupId,day,clock){
    if(!day||!clock)throw Object.assign(Error('Date required'),{staffMessage:'Choose both a date and time.'});
    await rpc('schedules',{p_action:'save',p_exam:bank,p_group:groupId,p_date:day,p_time:clock});
    await reload();
  }
  if(role==='Admin')action('Save schedule',controls,async()=>{
    await save(examSelect.value,groupSelect.value,date.value,time.value);
    feedback.textContent='Schedule saved for this exam and group.';
  });
  else {grid.querySelectorAll('input,select').forEach(input=>input.disabled=true);element('p','Administrators manage dates.',controls);}
  function prefill(){
    const entry=data.rows.find(row=>row.bank_id===examSelect.value&&row.group_id===groupSelect.value);
    date.value=entry?.scheduled_date??'';time.value=entry?.scheduled_time?.slice(0,5)??'09:00';
    feedback.textContent='';
  }
  examSelect.onchange=groupSelect.onchange=prefill;
  filter.onchange=render;
  function render(){
    output.replaceChildren();
    for(const bank of data.exams.filter(e=>!filter.value||e.id===filter.value)){
      const box=element('article',null,output);
      element('h3',bank.title,box);
      rows(box,['Exam','Group','Date + Time','Status','Actions'],data.groups.map(g=>{
        const entry=data.rows.find(r=>r.bank_id===bank.id&&r.group_id===g.id);
        const buttons=element('div');
        if(role==='Admin' && entry?.status!=='Finished'){
          const edit=element('details',null,buttons);element('summary','Edit date',edit);
          const fields=element('div',null,edit);fields.className='schedule-inline';
          const day=field(element,fields,'Date','date');day.value=entry?.scheduled_date??'';
          const clock=field(element,fields,'Time','time');clock.value=entry?.scheduled_time?.slice(0,5)??'09:00';
          action('Save',edit,()=>save(bank.id,g.id,day.value,clock.value));
          if(entry?.scheduled_date)action('Delete schedule',buttons,async()=>{
            if(!window.confirm('Remove this group’s schedule? Exam questions and results are retained.'))return;
            await rpc('schedules',{p_action:'delete',p_exam:bank.id,p_group:g.id});
            await reload();prefill();
          });
        }
        return [bank.title,g.name,entry?.scheduled_date
          ?entry.scheduled_date+' '+(entry.scheduled_time?.slice(0,5)??'Time not set'):'—',entry?.status??'Unscheduled',buttons];
      }));
    }
  }
  prefill();render();
}
