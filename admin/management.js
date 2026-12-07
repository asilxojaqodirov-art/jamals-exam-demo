import { SECTIONS, PER_SECTION, CSV_HEADER, csvToQuestions, questionsToCsv, copyPayload, duplicatePayload, chunk, sectionCounts, searchQuestions } from './question-tools.js';
const tracks=['Foundation','Bootcamp','Pre-SAT','Advanced'];
const sections=['Reading','Writing','Math'];
const label=(element,parent,text,tag='input')=>element(tag,null,element('label',text+' ',parent));

function download(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function sectionBars(parent,bank){
  const counts=sectionCounts(bank);
  const wrap=document.createElement('div');wrap.className='section-progress';parent.append(wrap);
  for(const section of SECTIONS){
    const box=document.createElement('div');wrap.append(box);
    const head=document.createElement('strong');head.textContent=section;
    const value=document.createElement('span');value.textContent=counts[section]+'/'+PER_SECTION;
    const bar=document.createElement('progress');bar.max=PER_SECTION;bar.value=Math.min(PER_SECTION,counts[section]);
    bar.setAttribute('aria-label',section+' '+counts[section]+' of '+PER_SECTION);
    box.append(head,value,bar);
  }
  return counts;
}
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
  const browser=element('div',null,work);
  const manage=(p_action,p_id=null,p_input={})=>rpc('exam_manager',{p_action,p_id,p_input});
  action('Create exam',edit,async()=>{
    if(!name.value.trim()) return;
    const id=await manage('create',null,{title:name.value,track:track.value,sitting:sitting.value});
    name.value='';edit.open=false;
    await render(id);
  });
  let version=0;
  async function render(selected){
    const examList=await manage('list');
    browser.replaceChildren();
    if(!examList.length){element('p','No exams in the catalog.',browser);return;}
    if(!questions) return;
    const overview=element('details',null,browser);
    element('summary','All exams · 30/30/30 progress',overview);
    overview.addEventListener('toggle',async()=>{
      if(!overview.open||overview.dataset.loaded)return;overview.dataset.loaded='true';
      try{
        const banks=await Promise.all(examList.map(e=>manage('questions',e.id)));
        examList.forEach((e,i)=>{const card=element('div',null,overview);element('h4',e.title,card);sectionBars(card,banks[i]);});
      }catch{delete overview.dataset.loaded;element('p','Could not load all exams.',overview);}
    });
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
      action('Save name',controls,async()=>{
        await manage('metadata',id,{title:title.value});
        await render(id);
      });
      action('Delete exam',controls,async()=>{
        if(!window.confirm('Remove this exam from the catalog? Existing attempt history is retained.'))return;
        await manage('remove',id);
        await render();
      });
      sectionBars(metadata,bank);
      const reply=element('p',null,metadata);reply.setAttribute('role','status');reply.className='import-report';
      const tools=element('div',null,metadata);tools.className='qb-toolbar';

      const importBox=element('details',null,metadata);
      element('summary','Import Arena JSON',importBox);
      const json=label(element,importBox,'Question file');json.type='file';json.accept='.json,application/json';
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

      const csvBox=element('details',null,metadata);
      element('summary','Bulk import CSV',csvBox);
      element('p','Columns: '+CSV_HEADER.join(', ')+'. "correct" is A–D (or 1–4). Quoted fields may contain commas and line breaks.',csvBox).className='muted';
      const csv=label(element,csvBox,'CSV file');csv.type='file';csv.accept='.csv,text/csv';
      const csvRow=element('div',null,csvBox);csvRow.className='row';
      action('Import CSV',csvRow,async()=>{
        if(!csv.files[0])return;
        const {questions,errors}=csvToQuestions(await csv.files[0].text());
        if(errors.length){reply.textContent='CSV not imported:\n'+errors.slice(0,12).join('\n')+(errors.length>12?'\n…and '+(errors.length-12)+' more':'');return;}
        if(!questions.length){reply.textContent='No questions found in the CSV.';return;}
        if(!window.confirm('Add '+questions.length+' questions from CSV to '+exam.title+'?'))return;
        for(const part of chunk(questions))await rpc('import_exam_questions',{p_exam:id,p_questions:part});
        await render(id);
      });
      action('Download CSV template',csvRow,()=>download('jamals-questions-template.csv',CSV_HEADER.join(',')+'\r\nReading,"Which choice best states the main idea?","Optional passage text",First,Second,Third,Fourth,B\r\n'));
      action('Export this exam as CSV',csvRow,()=>download(exam.title.replace(/[^\w-]+/g,'_')+'.csv',questionsToCsv(bank)));

      const copyBox=element('details',null,metadata);
      element('summary','Copy exam → another exam',copyBox);
      const targets=examList.filter(e=>e.id!==id);
      if(!targets.length) element('p','Create another exam first.',copyBox);
      else {
        const target=picker(element,copyBox,'Copy all '+bank.length+' questions into',targets.map(e=>[e.id,e.title]));
        action('Copy all questions',copyBox,async()=>{
          if(!bank.length){reply.textContent='This exam has no questions to copy.';return;}
          const name=targets.find(e=>e.id===target.value)?.title;
          const current=sectionCounts(await manage('questions',target.value));
          const incoming=sectionCounts(bank);
          const over=SECTIONS.filter(s=>current[s]+incoming[s]>PER_SECTION).map(s=>s+' '+(current[s]+incoming[s])+'/'+PER_SECTION);
          if(!window.confirm('Copy '+bank.length+' questions from '+exam.title+' into '+name+'?'+(over.length?'\nNote: target will have more than 30 in '+over.join(', ')+'.':'')))return;
          for(const part of chunk(copyPayload(bank)))await rpc('import_exam_questions',{p_exam:target.value,p_questions:part});
          reply.textContent='Copied '+bank.length+' questions into '+name+'.';
        });
      }

      const editor=element('article',null,detail);editor.className='question-editor';
      const review=element('section',null,detail);
      const toolbar=element('div',null,review);toolbar.className='qb-toolbar';
      const search=label(element,toolbar,'Search questions');search.type='search';search.setAttribute('aria-label','Search questions by text');
      const filter=picker(element,toolbar,'Section',[['','All sections'],...SECTIONS.map(x=>[x,x])]);
      const shown=element('span',null,toolbar);shown.className='muted';
      const listing=element('div',null,review);
      let editing=null;
      function form(q){
        editor.replaceChildren();
        element('h3',q?'Edit question':'Add a question',editor);
        const fields=element('div',null,editor);fields.className='editor-fields';
        const section=picker(element,fields,'Section',SECTIONS.map(x=>[x,x]));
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
      function draw(){
        const visible=searchQuestions(bank,search.value,filter.value);
        shown.textContent=visible.length+' of '+bank.length+' questions';
        listing.replaceChildren();
        if(!visible.length){element('p',bank.length?'No questions match this search.':'No questions yet. Add one above or import a file.',listing);return;}
        const wrap=element('div',null,listing);wrap.className='scroll';
        const tableNode=element('table',null,wrap);
        const head=element('tr',null,element('thead',null,tableNode));
        for(const text of ['#','Section','Question','Answer','Actions'])element('th',text,head).scope='col';
        const body=element('tbody',null,tableNode);
        visible.forEach((q,index)=>{
          const tr=element('tr',null,body);
          if(editing===q.id){inlineRow(tr,q,index);return;}
          element('td',String(index+1),tr);
          element('td',q.section,tr);
          element('td',q.prompt,tr);
          element('td','ABCD'[q.correct]+'. '+(q.options?.[q.correct]??''),tr);
          const buttons=element('div',null,element('td',null,tr));
          action('Preview',buttons,()=>preview(q,bank.filter(x=>x.section===q.section).indexOf(q)+1));
          action('Edit',buttons,()=>{editing=q.id;draw();});
          action('Duplicate',buttons,async()=>{await manage('save_question',id,duplicatePayload(q));await render(id);});
          action('Delete',buttons,async()=>{
            if(!window.confirm('Remove this question from future attempts?'))return;
            await manage('remove_question',id,{id:q.id});
            await render(id);
          }).className='danger';
        });
      }
      function inlineRow(tr,q,index){
        tr.className='inline-edit';
        element('td',String(index+1),tr);
        const section=element('select',null,element('td',null,tr));
        for(const name of SECTIONS)element('option',name,section).value=name;
        section.value=q.section;section.setAttribute('aria-label','Section');
        const cell=element('td',null,tr);
        const prompt=element('textarea',null,cell);prompt.value=q.prompt;prompt.setAttribute('aria-label','Question text');
        const options=q.options.map((value,i)=>{const input=element('input',null,cell);input.value=value;input.setAttribute('aria-label','Option '+'ABCD'[i]);return input;});
        const correct=element('select',null,element('td',null,tr));
        ['A','B','C','D'].forEach((x,i)=>{element('option',x,correct).value=String(i);});
        correct.value=String(q.correct);correct.setAttribute('aria-label','Correct answer');
        const buttons=element('div',null,element('td',null,tr));
        action('Save',buttons,async()=>{
          await manage('save_question',id,{id:q.id,section:section.value,prompt:prompt.value,passage:q.passage??'',
            options:options.map(input=>input.value),correct:Number(correct.value)});
          editing=null;await render(id);
        }).className='primary';
        action('Cancel',buttons,()=>{editing=null;draw();});
        action('Full editor',buttons,()=>{editing=null;draw();form(q);editor.scrollIntoView({block:'nearest'});});
      }
      function preview(q,number){
        const dialog=element('div',null,document.body);dialog.className='preview-dialog';
        dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Student preview');
        const card=element('div',null,dialog);card.className='preview-card';
        const top=element('div',null,card);top.className='preview-top';
        element('span',exam.title+' · '+q.section,top);
        element('span','Question '+number+' of '+bank.filter(x=>x.section===q.section).length,top);
        if(q.passage)element('p',q.passage,card).className='preview-passage';
        element('h3',q.prompt,card);
        const list=element('div',null,card);list.className='preview-options';
        q.options.forEach((option,i)=>{const node=element('div','ABCD'[i]+'.  '+option,list);if(i===q.correct)node.dataset.correct='';});
        element('p','Students see the same layout without the green highlight; the correct answer is shown here for staff only.',card).className='muted';
        const close=action('Close preview',card,()=>dialog.remove());
        dialog.onclick=event=>{if(event.target===dialog)dialog.remove();};
        dialog.onkeydown=event=>{if(event.key==='Escape')dialog.remove();};
        close.focus();
      }
      search.oninput=filter.onchange=draw;
      form();
      draw();
    }
  }
  await render();
}

export async function accommodations(parent,rpc,{element,action,rows}) {
  const section=element('article',null,parent);section.className='accommodation-panel';
  element('h3','Student accommodations',section);
  element('p','Extra time applies only to the selected student’s new attempts.',section);
  const people=(await rpc('user_directory')).filter(person=>person.kind==='Student');
  const entries=await rpc('accommodations');
  const deviceEntries=await rpc('device_exemptions');
  const studentFields=element('div',null,section);studentFields.className='accommodation-student-picker';
  const search=label(element,studentFields,'Search student');search.type='search';
  const list=picker(element,studentFields,'Student',[['','Choose a student']]);
  const timeCard=element('div',null,section);timeCard.className='accommodation-form-card';
  element('h4','Extra time',timeCard);
  element('p','Applies to this student’s future exam attempts.',timeCard);
  const timeFields=element('div',null,timeCard);timeFields.className='form-grid';
  const minutes=label(element,timeFields,'Extra minutes per section');Object.assign(minutes,{type:'number',min:1,max:60,value:5});
  const reason=picker(element,timeFields,'Reason',[['','Choose a reason'],...['Medical','Learning support','Other'].map(x=>[x,x])]);
  const note=label(element,timeFields,'Note','textarea');note.maxLength=400;
  const deviceCard=element('div',null,section);deviceCard.className='accommodation-form-card';
  element('h4','Device exceptions',deviceCard);
  element('p','Approve only the camera or microphone exception that applies.',deviceCard);
  const checks=element('div',null,deviceCard);checks.className='device-checks';
  const noCamera=element('input');noCamera.type='checkbox';
  const noMic=element('input');noMic.type='checkbox';
  const cameraLabel=element('label',null,checks);cameraLabel.className='device-check';cameraLabel.append(noCamera,document.createTextNode('Allow exam without a camera'));
  const micLabel=element('label',null,checks);micLabel.className='device-check';micLabel.append(noMic,document.createTextNode('Allow exam without a microphone'));
  const deviceFields=element('div',null,deviceCard);deviceFields.className='form-grid';
  const deviceReason=picker(element,deviceFields,'Reason',[['','Choose a reason'],...['Medical','Learning support','Other'].map(x=>[x,x])]);
  const deviceNote=label(element,deviceFields,'Note','textarea');deviceNote.maxLength=400;
  const destination=element('div',null,section);destination.className='accommodation-records';
  element('h4','Saved accommodations',destination);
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
    const device=deviceEntries.find(r=>r.id===id);
    noCamera.checked=!!device?.camera_exempt;noMic.checked=!!device?.mic_exempt;
    deviceReason.value=device?.reason??'';deviceNote.value=device?.note??'';
  }
  search.oninput=()=>refreshPeople(list.value);
  list.onchange=()=>load(list.value);
  refreshPeople();
  action('Save accommodation',timeCard,async()=>{
    if(!list.value||!minutes.checkValidity()||!reason.value||!note.value.trim())throw Error('Complete accommodation');
    await rpc('accommodations',{p_student:list.value,p_minutes:minutes.valueAsNumber,p_reason:reason.value,p_note:note.value});
    await refresh();
  });
  action('Save device exception',deviceCard,async()=>{
    if(!list.value||((noCamera.checked||noMic.checked)&&(!deviceReason.value||!deviceNote.value.trim())))throw Error('Provide a reason and note for approved device exceptions');
    await rpc('device_exemptions',{p_student:list.value,p_camera:noCamera.checked,p_mic:noMic.checked,p_reason:deviceReason.value||null,p_note:deviceNote.value||null});
    await refresh();
  });
  function render(){
    destination.replaceChildren();
    const displayed=[...new Map([...entries,...deviceEntries].map(item=>[item.id,item])).values()];
    rows(destination,['Student','Group','Extra minutes','Device exceptions','Reason','Added by','Date','Actions'],displayed.map(item=>{
      const device=deviceEntries.find(r=>r.id===item.id);
      const buttons=element('div');
      action('Edit',buttons,()=>load(item.id));
      action('Remove',buttons,async()=>{
        await rpc('accommodations',{p_student:item.id,p_minutes:0});
        await refresh();
      });
      return [item.student_name,item.group_name,item.extra_minutes,
        [device?.camera_exempt?'No camera':'',device?.mic_exempt?'No microphone':''].filter(Boolean).join(', ')||'—',
        item.reason??device?.reason,item.updated_by??device?.updated_by,
        (item.updated_at??device?.updated_at)&&new Date(item.updated_at??device?.updated_at).toLocaleDateString('en-GB',{timeZone:'Asia/Tashkent'}),buttons];
    }));
  }
  async function refresh(){entries.splice(0,entries.length,...await rpc('accommodations'));deviceEntries.splice(0,deviceEntries.length,...await rpc('device_exemptions'));render();}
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
