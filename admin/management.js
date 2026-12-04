const tracks=['Foundation','Bootcamp','Pre-SAT','Advanced'];
const sections=['Reading','Writing','Math'];
const label=(element,parent,text,tag='input')=>element(tag,null,element('label',text+' ',parent));

function picker(element,parent,name,items) {
  const field=label(element,parent,name,'select');
  for (const [value,text] of items) element('option',text,field).value=value;
  return field;
}

export async function examManager(parent,rpc,{element,action,rows},{questions}) {
  const work=element('section',null,parent);
  const edit=element('details',null,work);
  element('summary','Add exam',edit);
  const addFields=element('div',null,edit);addFields.className='row';
  const name=label(element,addFields,'Name');
  const track=picker(element,addFields,'Level',tracks.map(x=>[x,x]));
  const sitting=picker(element,addFields,'Sitting',['Midterm','Final'].map(x=>[x,x]));
  const date=label(element,addFields,'Date');date.type='date';
  const browser=element('div',null,work);
  const manage=(p_action,p_id=null,p_input={})=>rpc('exam_manager',{p_action,p_id,p_input});
  action('Create exam',edit,async()=>{
    if(!name.value.trim()) return;
    const id=await manage('create',null,{title:name.value,track:track.value,sitting:sitting.value,date:date.value||null});
    name.value='';date.value='';edit.open=false;
    await render(id);
  });
  let version=0;
  async function render(selected){
    const examList=await manage('list');
    browser.replaceChildren();
    if(!examList.length){element('p','No exams in the catalog.',browser);return;}
    if(!questions){
      rows(browser,['Exam','Level','Date','Reading','Writing','Math','Status','Edit'],examList.map(exam=>{
        const field=element('details');
        element('summary','Edit date',field);
        const date=label(element,field,'Date');
        date.type='date';date.value=exam.catalog_scheduled?exam.exam_date:'';
        const value=element('span',exam.catalog_scheduled?exam.exam_date:'—');
        action('Save date',field,async()=>{
          const prior=value.textContent;
          value.textContent=date.value||'—';
          try{await manage('date',exam.id,{date:date.value||null});await render(exam.id);}
          catch(error){value.textContent=prior;throw error;}
        });
        return [exam.title,exam.track,value,exam.reading,exam.writing,exam.math,
          exam.catalog_scheduled?'Scheduled':'Unscheduled',field];
      }));
      return;
    }
    const field=picker(element,browser,'Exam',examList.map(e=>[e.id,e.title]));
    if(examList.some(e=>e.id===selected))field.value=selected;
    const detail=element('div',null,browser);
    field.onchange=()=>open().catch(()=>{detail.textContent='Could not load this exam.';});
    await open();
    async function open(){
      const id=field.value;
      const request=++version;
      const exam=examList.find(e=>e.id===id);
      detail.replaceChildren(element('p','Loading questions…'));
      const bank=await manage('questions',id);
      if(request!==version||field.value!==id)return;
      detail.replaceChildren();
      const metadata=element('article',null,detail);
      element('h3','Exam settings',metadata);
      const controls=element('div',null,metadata);controls.className='row';
      const title=label(element,controls,'Name');title.value=exam.title;
      const day=label(element,controls,'Date');day.type='date';day.value=exam.catalog_scheduled?exam.exam_date:'';
      action('Save exam',controls,async()=>{
        await manage('metadata',id,{title:title.value,date:day.value||null});
        await render(id);
      });
      action('Delete exam',controls,async()=>{
        if(!window.confirm('Remove this exam from the catalog? Existing attempt history is retained.'))return;
        await manage('remove',id);
        await render();
      });
      element('p',sections.map(section=>section+' '+bank.filter(q=>q.section===section).length+'/30').join(' · '),metadata);
      const importBox=element('details',null,metadata);
      element('summary','Import Arena JSON',importBox);
      const json=label(element,importBox,'Question file');json.type='file';json.accept='.json,application/json';
      const reply=element('p',null,importBox);reply.setAttribute('role','status');
      action('Import questions',importBox,async()=>{
        if(!json.files[0]) return;
        let data;
        try{data=JSON.parse(await json.files[0].text());}
        catch{reply.textContent='Choose a valid JSON file.';return;}
        const questions=Array.isArray(data)?data:data?.questions;
        if(!Array.isArray(questions)||!questions.length||questions.length>200){
          reply.textContent='Provide a JSON array of 1–200 questions.';return;
        }
        if(!window.confirm('Add '+questions.length+' questions to '+exam.title+'?'))return;
        await rpc('import_exam_questions',{p_exam:id,p_questions:questions});
        await render(id);
      });
      const editor=element('article',null,detail);
      const review=element('section',null,detail);
      const filter=picker(element,review,'Section',[['','All sections'],...sections.map(x=>[x,x])]);
      const listing=element('div',null,review);
      function form(q){
        editor.replaceChildren();
        element('h3',q?'Edit question':'Add a question',editor);
        const fields=element('div',null,editor);fields.className='editor-fields';
        const section=picker(element,fields,'Section',sections.map(x=>[x,x]));
        section.value=q?.section??(filter.value||'Reading');
        const prompt=label(element,fields,'Question text','textarea');prompt.value=q?.prompt??'';
        const passage=label(element,fields,'Passage (optional)','textarea');passage.value=q?.passage??'';
        const options=['A','B','C','D'].map((letter,i)=>{
          const input=label(element,fields,'Option '+letter);input.value=q?.options?.[i]??''; return input;
        });
        const correct=picker(element,fields,'Correct answer',['A','B','C','D'].map((x,i)=>[String(i),x]));
        correct.value=String(q?.correct??0);
        action('Save question',editor,async()=>{
          await manage('save_question',id,{id:q?.id??null,section:section.value,prompt:prompt.value,passage:passage.value,
            options:options.map(input=>input.value),correct:Number(correct.value)});
          await render(id);
        });
        if(q) action('Cancel',editor,()=>form());
      }
      filter.onchange=()=>{
        listing.replaceChildren();
        rows(listing,['Section','Question','Answer','Actions'],bank.filter(q=>!filter.value||q.section===filter.value).map(q=>{
          const buttons=element('div');
          action('Edit',buttons,()=>{form(q);editor.scrollIntoView({block:'nearest'});});
          action('Delete',buttons,async()=>{
            if(!window.confirm('Remove this question from future attempts?'))return;
            await manage('remove_question',id,{id:q.id});
            await render(id);
          });
          return [q.section,q.prompt,'ABCD'[q.correct],buttons];
        }));
      };
      form();
      filter.onchange();
    }
  }
  await render();
}

export async function accommodations(parent,rpc,{element,action,rows}) {
  const section=element('article',null,parent);
  element('h3','Student accommodations',section);
  element('p','Extra time applies only to the selected student’s new attempts.',section);
  const people=(await rpc('user_directory')).filter(person=>person.kind==='Student');
  const entries=await rpc('accommodations');
  const search=label(element,section,'Search student');search.type='search';
  const list=picker(element,section,'Student',[['','Choose a student']]);
  const minutes=label(element,section,'Extra minutes per section');Object.assign(minutes,{type:'number',min:1,max:60,value:5});
  const reason=picker(element,section,'Reason',[['','Choose a reason'],...['Medical','Learning support','Other'].map(x=>[x,x])]);
  const note=label(element,section,'Note','textarea');note.maxLength=400;
  const destination=element('div',null,section);
  function refreshPeople(selected=''){
    list.replaceChildren(element('option','Choose a student'));
    list.options[0].value='';
    for(const person of people.filter(p=>p.name.toLowerCase().includes(search.value.trim().toLowerCase())).slice(0,150)){
      element('option',person.name+' · '+(person.group_name??person.level),list).value=person.id;
    }
    list.value=selected;
  }
  function load(id){
    search.value='';
    refreshPeople(id);
    const prior=entries.find(r=>r.id===id);
    minutes.value=prior?.extra_minutes??5;reason.value=prior?.reason??'';note.value=prior?.note??'';
  }
  search.oninput=()=>refreshPeople(list.value);
  list.onchange=()=>load(list.value);
  refreshPeople();
  action('Save accommodation',section,async()=>{
    if(!list.value||!minutes.checkValidity()||!reason.value||!note.value.trim())throw Error('Complete accommodation');
    await rpc('accommodations',{p_student:list.value,p_minutes:minutes.valueAsNumber,p_reason:reason.value,p_note:note.value});
    await refresh();
  });
  function render(){
    destination.replaceChildren();
    rows(destination,['Student','Group','Extra minutes','Reason','Added by','Date','Actions'],entries.map(item=>{
      const buttons=element('div');
      action('Edit',buttons,()=>load(item.id));
      action('Remove',buttons,async()=>{
        await rpc('accommodations',{p_student:item.id,p_minutes:0});
        await refresh();
      });
      return [item.student_name,item.group_name,item.extra_minutes,item.reason,item.updated_by,
        item.updated_at&&new Date(item.updated_at).toLocaleDateString('en-GB',{timeZone:'Asia/Tashkent'}),buttons];
    }));
  }
  async function refresh(){entries.splice(0,entries.length,...await rpc('accommodations'));render();}
  render();
}

export async function teachersDirectory(body,groups,rpc,{element,rows}){
  const directory=(await rpc('user_directory')).filter(x=>x.kind==='Teacher');
  const controls=element('div',null,body);controls.className='row';
  const search=label(element,controls,'Search name');search.type='search';
  const subject=picker(element,controls,'Subject',[['','All subjects'],...sections.map(s=>[s,s])]);
  const output=element('div',null,body);
  const names=new Map(groups.map(g=>[g.id,g.name]));
  function render(){
    output.replaceChildren();
    rows(output,['Teacher','Subjects','Groups','Status'],directory
      .filter(t=>t.name.toLowerCase().includes(search.value.trim().toLowerCase())&&(!subject.value||t.subjects?.includes(subject.value)))
      .map(t=>{
        const tags=element('div');tags.className='group-tags';
        for(const name of t.groups?.map(id=>names.get(id)).filter(Boolean)??[])element('span',name,tags);
        return [t.name,t.subjects?.join(', '),tags,t.banned?'Banned':'Active'];
      }));
  }
  controls.oninput=render;render();
}
