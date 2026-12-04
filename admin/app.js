import { request, rpc } from './api.js';
import { statusLabel, matchesAttempt, csvCell, sectionScore } from './attempts.js';
import { borderline, online } from './rules.js';

const tabs = ['Dashboard','Start Exam','Live Monitoring','Results','Rankings','Teachers',
  'Students/Bans','Question Bank','Snapshots','Logs','Settings'];
const app = document.querySelector('#app');
const alert = document.querySelector('#error');
const roles = ['Admin','Proctor','Teacher'];
const attemptFields = 'id,exam_id,student_name,code_label,status,result,reading_pct,writing_pct,math_pct,warnings,last_seen,started_at';
let session, role, panel, interval, renderId = 0;
let catalog, groupPicker, selectedGroup;
const message = 'Xatolik yuz berdi, proktorga murojaat qiling';

function element(tag, value, parent) {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  parent?.append(node);
  return node;
}
function action(label, parent, run) {
  const button = element('button', label, parent);
  button.onclick = async () => {
    button.disabled = true;
    alert.textContent = '';
    try { await run(); }
    catch (error) { alert.textContent = error.staffMessage ?? message; }
    finally { button.disabled = false; }
  };
  return button;
}
const authorized = () => ({ bearer: session.access_token });
const table = (name, query) => request('/rest/v1/jamals_'+name+'?'+query, authorized());
const staffRpc = (name, params) => rpc(name, params, authorized());

function login() {
  document.body.classList.remove('staff');
  renderId++;
  clearInterval(interval);
  app.innerHTML = '<h1>Staff sign in</h1><form class="panel stack"><label>Email <input name="email" type="email" autocomplete="username" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label><button class="primary">Sign in</button></form>';
  app.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    alert.textContent = '';
    try {
      session = await request('/auth/v1/token?grant_type=password', {
        method:'POST', body:Object.fromEntries(new FormData(form)),
      });
      role = await staffRpc('role');
      if (!roles.includes(role)) throw new Error('Role not allowed');
      shell();
    } catch {
      session = undefined;
      alert.textContent = message;
    } finally { button.disabled = false; }
  };
}
function shell() {
  app.replaceChildren();
  const header = element('div', null, app);
  document.body.classList.add('staff');
  header.className = 'row staff-header';
  element('h1','Staff portal', header);
  element('span',role,header);
  action('Sign out', header, async () => {
    const options = authorized();
    session = undefined;
    login();
    await request('/auth/v1/logout', { method:'POST', ...options });
  });
  const menu = element('button','☰',header);
  menu.className = 'menu-toggle';
  menu.setAttribute('aria-label','Staff menu');
  menu.setAttribute('aria-controls','staff-nav');
  const backdrop = element('button',null,app);
  backdrop.className = 'menu-backdrop';
  backdrop.tabIndex = -1;
  backdrop.setAttribute('aria-hidden','true');
  const navigation = element('nav', null, app);
  navigation.id = 'staff-nav';
  const openMenu = (open, restoreFocus = false) => {
    app.classList.toggle('menu-open',open);
    menu.setAttribute('aria-expanded',String(open));
    if (open) navigation.querySelector('[aria-pressed=true]')?.focus();
    if (restoreFocus) menu.focus();
  };
  openMenu(false);
  menu.onclick = () => openMenu(!app.classList.contains('menu-open'));
  backdrop.onclick = () => openMenu(false,true);
  app.onkeydown = event => {
    if (event.key === 'Escape' && app.classList.contains('menu-open')) openMenu(false,true);
  };
  navigation.setAttribute('aria-label','Staff sections');
  for (const tab of tabs) {
    const button = action(tab, navigation, () => {
      openMenu(false,app.classList.contains('menu-open'));
      return show(tab);
    });
    button.dataset.tab = tab;
  }
  const controls = element('div',null,app);
  controls.className = 'row';
  const label = element('label','Test group ',controls);
  groupPicker = element('select',null,label);
  groupPicker.onchange = () => {
    selectedGroup = groupPicker.value;
    show(app.querySelector('[data-tab][aria-pressed=true]')?.dataset.tab ?? 'Dashboard');
  };
  panel = element('section', null, app);
  selectedGroup = '';
  catalog = undefined;
  const current = session;
  refreshGroups().then(() => { if (session === current) show('Dashboard'); })
    .catch(() => { if (session === current) alert.textContent = message; });
}

function rows(parent, headings, items) {
  if (!items.length) { element('p','No records found.',parent); return; }
  const wrapper = element('div',null,parent);
  wrapper.className = 'scroll';
  const table = element('table',null,wrapper);
  const header = element('tr',null,element('thead',null,table));
  headings.forEach(text => element('th',text,header).scope = 'col');
  const body = element('tbody',null,table);
  for (const item of items) {
    const row = element('tr',null,body);
    for (const value of item) {
      const cell = element('td',null,row);
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
}
function evidenceImage(image, title, parent) {
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image ?? '')) return;
  const node = element('img',null,parent);
  node.alt = title;
  node.src = image;
}
function verdictControl(attempt) {
  const root = element('div',attempt.result);
  if (role !== 'Admin' || !borderline(attempt)) return root;
  const label = element('label','Override reason ',root);
  const reason = element('input',null,label);
  const button = action('Set PASS',root,async () => {
    if (!borderline(attempt) || !reason.value.trim()) throw new Error('Not eligible');
    await staffRpc('override',{ p_attempt:attempt.id, p_decision:'PASS', p_reason:reason.value.trim() });
    await show('Results');
  });
  button.disabled = true;
  reason.oninput = () => { button.disabled = !reason.value.trim(); };
  return root;
}
async function refreshGroups(preferred = selectedGroup) {
  const current = session;
  const data = await staffRpc('group_catalog');
  if (current !== session) return;
  catalog = data;
  groupPicker.replaceChildren();
  for (const group of catalog.groups) element('option',group.name,groupPicker).value = group.id;
  groupPicker.value = catalog.groups.some(group=>group.id===preferred) ? preferred : (catalog.groups.find(group=>group.midterm_id || group.final_id) ?? catalog.groups[0])?.id ?? '';
  selectedGroup = groupPicker.value;
}
const groupAction = (action, group, { name = null, teacher = null, date = null } = {}) =>
  staffRpc('manage_group',{p_action:action,p_group:group,p_name:name,p_teacher:teacher,p_date:date});
const examQuery = group => [group?.midterm_id,group?.final_id].filter(Boolean).join(',');
const groupFilter = group => '&group_name=eq.'+encodeURIComponent(group.name).replaceAll("'","%27");
const exams = group => examQuery(group)
  ? table('exams','select=id,title,level,group_name,teacher,exam_date,enabled,archived_at&id=in.('+examQuery(group)+')')
  : Promise.resolve([]);

function groupControls(body, group) {
  if (role !== 'Admin') return;
  const box = element('details',null,body);
  element('summary','Manage groups',box);
  const labeled = (tag,text,parent) => element(tag,null,element('label',text+' ',parent));
  const create = element('div',null,box);
  create.className = 'row';
  const name = labeled('input','New group name',create);
  name.maxLength = 80;
  action('Create group',create,async()=>{
    const id = await groupAction('create',null,{name:name.value});
    await refreshGroups(id);
    await show('Dashboard');
  });
  if (!group) return;
  const assign = element('div',null,box);
  assign.className = 'row';
  const teacher = labeled('select','Teacher',assign);
  element('option','Choose a teacher',teacher).value = '';
  for (const person of catalog.teachers) element('option',person.name,teacher).value = person.id;
  teacher.value = group.teacher_id ?? '';
  action('Assign teacher',assign,async()=>{
    if (!teacher.value) return;
    await groupAction('teacher',group.id,{teacher:teacher.value});
    await refreshGroups();
    await show('Dashboard');
  });
  const enroll = element('div',null,box);
  enroll.className = 'row';
  const student = labeled('input','Student name',enroll);
  student.maxLength = 120;
  const feedback = element('p',null,box);
  feedback.setAttribute('role','status');
  action('Add student',enroll,async()=>{
    const name = student.value.trim();
    if (!name) return;
    await groupAction('student',group.id,{name});
    feedback.textContent = name+' added to '+group.name;
    student.value = '';
  });
  if (!group.midterm_id && !group.final_id) {
    const settings = element('div',null,box);
    settings.className = 'row';
    const track = labeled('select','Level',settings);
    for (const name of ['Bootcamp','Pre-SAT','Advanced']) element('option',name,track).value = name;
    track.value = group.track;
    action('Set level',settings,async()=>{
      await staffRpc('group_track',{p_group:group.id,p_track:track.value});
      await refreshGroups();
      await show('Dashboard');
    });
  }
  for (const [sitting,exam] of [['Midterm',group.midterm_id],['Final',group.final_id]]) {
    if (exam) continue;
    const schedule = element('div',null,box);
    schedule.className = 'row';
    const date = labeled('input',sitting+' date',schedule);
    date.type = 'date';
    action('Schedule '+sitting.toLowerCase(),schedule,async()=>{
      if (!date.value) return;
      await staffRpc('schedule_bank',{p_group:group.id,p_sitting:sitting,p_date:date.value});
      await refreshGroups();
      await show('Dashboard');
    });
  }
}

function saveCsv(columns, visible) {
  const data = [columns, ...visible].map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = 'jamals-attempts.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
async function attemptDetails(attempt, exam, parent) {
  const detail = element('section');
  detail.className = 'panel';
  const size = 30;
  const english = Number.isFinite(attempt.reading_pct) && Number.isFinite(attempt.writing_pct)
    ? (attempt.reading_pct+attempt.writing_pct)/2+'%' : '—';
  element('h3',attempt.student_name,detail);
  rows(detail,['Group','Exam','Date','Reading','Writing','Math','English average','Math %','Result'],[[
    exam?.group_name,exam?.title,exam?.exam_date,sectionScore(attempt.reading_pct,size),
    sectionScore(attempt.writing_pct,size),sectionScore(attempt.math_pct,size),english,attempt.math_pct,attempt.result,
  ]]);
  const audit = role === 'Admin'
    ? await table('audit','select=at,action,reason&attempt_id=eq.'+attempt.id+'&order=at.desc') : [];
  element('h4','Audit log',detail);
  rows(detail,['Time','Action','Reason'],audit.map(entry=>[entry.at,entry.action,entry.reason]));
  parent.replaceChildren(detail);
}

function groupProgress(parent, groups, rankings) {
  parent.replaceChildren();
  if (!groups.length) element('p','No code batches found.',parent);
  for (const group of groups) {
    const card = element('article',null,parent);
    element('h3',group.group_name,card);
    const progress = element('progress',null,card);
    Object.assign(progress,{max:group.total,value:group.finished});
    progress.setAttribute('aria-label',group.group_name+' completion');
    element('p',group.finished+' / '+group.total+' finished',card);
    if (!group.completed_at) {
      element('p','Leaderboard unlocks once everyone in your group finishes',card);
      const pending = element('ul',null,card);
      for (const name of group.pending) element('li',name,pending);
      continue;
    }
    const banner = element('p','Group '+group.group_name+' complete - leaderboard unlocked',card);
    banner.setAttribute('role','status');
    if (rankings) rows(card,['Rank','Name','Group','Reading %','Writing %','Math %','Total %','Result','Time'],
      group.rows.map(a=>[a.rank,a.name,a.group_name,a.reading,a.writing,a.math,a.total,a.result,
        new Date(a.finished_at).toLocaleString('en-GB',{timeZone:'Asia/Tashkent'})]));
  }
}

async function questionBank(body, view) {
  const banks = await staffRpc('bank',{p_bank:null,p_question:null});
  const selector = element('select',null,element('label','Exam bank ',body));
  for (const bank of banks) {
    element('option',bank.track+' '+bank.sitting+' · '+bank.count+' questions',selector).value = bank.exam_id;
  }
  const editor = element('section',null,body);
  const open = async () => {
    const key = selector.value;
    const questions = await staffRpc('bank',{p_bank:key,p_question:null});
    if (view !== renderId || selector.value !== key) return;
    editor.replaceChildren();
    const form = element('article',null,editor);
    element('h3','Add a question',form);
    const layout = element('div',null,form);
    layout.className = 'editor-fields';
    const field = (tag,label) => element(tag,null,element('label',label,layout));
    const section = field('select','Section');
    for (const name of ['Reading','Writing','Math']) element('option',name,section).value=name;
    const passage = field('textarea','Passage (optional)');
    const prompt = field('textarea','Question text');
    const options = ['A','B','C','D'].map(letter=>field('input','Option '+letter));
    const correct = field('select','Correct answer');
    for (const [i,letter] of ['A','B','C','D'].entries()) element('option',letter,correct).value=i;
    const counts = ['Reading','Writing','Math'].map(name=>name+' '+questions.filter(q=>q.section===name).length+'/30');
    element('p',counts.join(' · '),form);
    action('Save question',form,async()=>{
      if (!prompt.value.trim() || options.some(o=>!o.value.trim())) throw new Error('Complete all fields');
      const updated = await staffRpc('bank',{p_bank:key,p_question:{section:section.value,prompt:prompt.value,
        passage:passage.value,options:options.map(o=>o.value),correct:Number(correct.value)}});
      const current = Array.from(selector.options).find(option=>option.value===key);
      const bank = banks.find(bank=>bank.exam_id===key);
      current.textContent = bank.track+' '+bank.sitting+' · '+updated.length+' questions';
      await open();
    });
    const review = element('details',null,editor);
    element('summary','Review '+questions.length+' questions',review);
    rows(review,['Section','Question','A','B','C','D','Answer'],
      questions.map(q=>[q.section,q.prompt,...q.options,'ABCD'[q.correct]]));
  };
  selector.onchange = () => open().catch(()=>{alert.textContent=message;});
  if (banks.length) await open();
}

async function settings(body,group) {
  const policy = element('article',null,body);
  element('h3','Snapshots and recordings',policy);
  element('p','Live camera and screen snapshots are removed when an attempt finishes. Continuous audio or video recordings are not collected.',policy);
  if (role !== 'Admin' || !group) return;
  const [data,roster] = await Promise.all([
    exams(group),
    table('rosters','select=id,student_name,extra_minutes&level=eq.Foundation&order=student_name'+groupFilter(group)),
  ]);
  const lifecycle = element('article',null,body);
  element('h3','Exam management',lifecycle);
  for (const exam of data) {
    const row = element('div',null,lifecycle);
    row.className='row';
    const status = element('span',exam.title+(exam.archived_at?' · Archived':''),row);
    if (!exam.archived_at) action('Archive exam',row,async()=>{
      if (!window.confirm('Archive this exam and disable new sign-ins? Existing results are retained.')) return;
      await staffRpc('staff_settings',{p_action:'archive',p_id:exam.id});
      await show('Settings');
    });
    action('Delete unused exam',row,async()=>{
      if (!window.confirm('Permanently delete this scheduled exam? Only exams with no issued codes or attempts can be deleted.')) return;
      await staffRpc('staff_settings',{p_action:'delete_unused',p_id:exam.id});
      await refreshGroups();
      await show('Settings');
    });
    action('Delete finished snapshots',row,async()=>{
      if (!window.confirm('Permanently delete the saved snapshots for finished attempts in this exam?')) return;
      await staffRpc('staff_settings',{p_action:'clear_snapshots',p_id:exam.id});
      status.textContent=exam.title+' · Finished snapshots cleared';
    });
  }
  if (!data.length) element('p','No exams scheduled for this group.',lifecycle);
  const access = element('article',null,body);
  element('h3','Student accommodations',access);
  element('p','Set extra minutes per scored module. Changes apply to new attempts. Set 0 to remove extra time.',access);
  for (const student of roster) {
    const row = element('div',null,access);
    row.className='row';
    const minutes = element('input',null,element('label',student.student_name+' ',row));
    Object.assign(minutes,{type:'number',min:0,max:60,step:1,value:student.extra_minutes,required:true});
    const feedback = element('span',null,row);
    feedback.setAttribute('role','status');
    action('Save extra time',row,async()=>{
      if (!minutes.checkValidity()) return;
      await staffRpc('staff_settings',{p_action:'accommodation',p_id:student.id,p_minutes:minutes.valueAsNumber});
      feedback.textContent = minutes.valueAsNumber ? 'Saved' : 'Extra time removed';
    });
  }
  if (!roster.length) element('p','Add students to this group first.',access);
}

async function show(tab) {
  clearInterval(interval);
  const id = ++renderId;
  const group = catalog?.groups.find(group => group.id === selectedGroup);
  const examIds = examQuery(group);
  for (const button of app.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed',String(button.dataset.tab === tab));
  panel.replaceChildren(element('h2',tab));
  const content = element('div','Loading…',panel);
  try {
    if (!group && !['Dashboard','Settings','Question Bank'].includes(tab)) {
      content.textContent = 'Choose a test group first.';
      return;
    }
    if (tab === 'Live Monitoring' || tab === 'Snapshots') {
      if (!examIds) { content.textContent = 'No exams scheduled.'; return; }
      const grid = element('div');
      grid.className = 'grid';
      const refresh = async () => {
        const active = await table('attempts','select='+attemptFields+'&exam_id=in.('+examIds+
          ')&status=eq.in_progress&order=last_seen.desc&limit=100');
        const attempts = active.filter(online);
        if (id !== renderId) return;
        const evidence = attempts.length ? await table('evidence',
          'select=attempt_id,selfie_data,selfie_flag'+(tab === 'Live Monitoring' ? ',snapshot_data' : '')+
          '&attempt_id=in.('+attempts.map(attempt=>attempt.id).join(',')+')') : [];
        if (id !== renderId) return;
        content.replaceChildren(grid);
        grid.replaceChildren();
        const lookup = new Map(evidence.map(item => [item.attempt_id,item]));
        for (const attempt of attempts) {
          const item = lookup.get(attempt.id);
          if (tab === 'Snapshots' && !item) continue;
          const card = element('article',null,grid);
          element('h3',attempt.student_name,card);
          if (tab === 'Live Monitoring') {
            const badge = element('p',online(attempt) ? 'LIVE' : 'OFFLINE',card);
            badge.liveAttempt = attempt;
          }
          if (item?.selfie_flag) element('p',item.selfie_flag,card);
          evidenceImage(item?.selfie_data,'Last selfie',card);
          evidenceImage(item?.snapshot_data,'Last screen snapshot',card);
        }
        if (!grid.children.length) element('p','No students are online in this group.',grid);
      };
      await refresh();
      if (tab === 'Live Monitoring' && id === renderId) {
        let next = Date.now()+5000;
        interval = setInterval(() => {
          for (const badge of grid.querySelectorAll('p')) {
            if (badge.liveAttempt) badge.textContent = online(badge.liveAttempt) ? 'LIVE' : 'OFFLINE';
          }
          if (Date.now() < next) return;
          next = Infinity;
          refresh().catch(() => { if (id === renderId) alert.textContent = message; })
            .finally(() => { next = Date.now()+5000; });
        },1000);
      }
      return;
    }
    const body = element('div');
    body.className = tab === 'Rankings' ? 'rankings-view' : tab === 'Results' ? 'results-view' : '';
    if (tab === 'Dashboard') {
      groupControls(body,group);
      if (group) {
        const data = await exams(group);
        const teacher = catalog.teachers.find(person=>person.id===group.teacher_id)?.name;
        element('p','Teacher: '+(teacher ?? data[0]?.teacher ?? 'Unassigned'),body);
        const slots = [['Midterm',group.midterm_id],['Final',group.final_id]];
        rows(body,['Exam','Date','Status'],slots.map(([label,id])=>{
          const exam = data.find(exam=>exam.id===id);
          return [label,exam?.exam_date,exam ? (exam.enabled?'Enabled':'Disabled') :
            label==='Final'?'Awaiting verified final questions':'Unscheduled'];
        }));
      }
    } else if (tab === 'Start Exam') {
      const [data, roster] = await Promise.all([
        exams(group),table('rosters','select=id,student_name&level=eq.Foundation&banned=eq.false&order=student_name'+groupFilter(group)),
      ]);
      const setup = element('article',null,body);
      element('h3','Attendance',setup);
      element('p',group.name+' · '+group.track,setup);
      if (!roster.length) {
        element('p','Who is taking the exam? Add one student name per line.',setup);
        if (role !== 'Teacher' || group.teacher_id === session.user?.id) {
          const names = element('textarea',null,element('label','Student names',setup));
          names.rows = 5;
          action('Add students',setup,async()=>{
            const selected = names.value.split(/\r?\n/).map(name=>name.trim()).filter(Boolean);
            if (!selected.length) return;
            await staffRpc('enroll_students',{p_group:group.id,p_names:selected});
            await show('Start Exam');
          });
        }
      } else {
        const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent'}).format(new Date());
        const picker = element('select',null,element('label','Exam ',setup));
        for (const exam of data.filter(exam => exam.enabled && exam.exam_date === today))
          element('option',exam.title+' · '+exam.exam_date,picker).value = exam.id;
        if (!picker.options.length) element('p','No exam is scheduled for today in this group.',setup);
        const attendance = element('div',null,setup);
        attendance.className = 'attendance';
        const marks = roster.map(person=>{
          const label = element('label',null,attendance);
          const checkbox = element('input',null,label);
          Object.assign(checkbox,{type:'checkbox',value:person.id});
          element('span',person.student_name,label);
          return checkbox;
        });
        const summary = element('p',null,setup);
        summary.setAttribute('role','status');
        action('Mark everyone here',setup,()=>{ marks.forEach(mark=>{mark.checked=true;}); updateAttendance(); });
        const assignment = element('section',null,body);
        let issued = false;
        const issue = role==='Admin' && action('Assign codes to students here',setup,async()=>{
          const selected = marks.filter(mark=>mark.checked).map(mark=>mark.value);
          const codes = await staffRpc('issue_attendance',{p_exam:picker.value,p_students:selected});
          issued = true;
          marks.forEach(mark=>{mark.disabled=true;});
          picker.disabled = true;
          element('h3','Assigned codes',assignment);
          rows(assignment,['Student','Exam code'],codes.map(entry=>[entry.student_name,entry.code]));
          action('Download codes',assignment,()=>saveCsv(['Student','Exam code'],codes.map(entry=>[entry.student_name,entry.code])));
          setTimeout(updateAttendance,0);
        });
        function updateAttendance() {
          const count = marks.filter(mark=>mark.checked).length;
          summary.textContent = count+' of '+roster.length+' marked here'+(count>100?' · maximum 100 per batch':'');
          if (issue) issue.disabled = issued || !picker.value || !count || count>100;
        }
        attendance.onchange = updateAttendance;
        updateAttendance();
      }
    } else if (tab === 'Results' || tab === 'Rankings') {
      const progress = element('section');
      progress.setAttribute('aria-label','Group progress');
      let previous;
      let refreshing = false;
      const refresh = async () => {
        if (refreshing) return;
        refreshing = true;
        try {
          const groups = (await staffRpc('staff_leaderboards')).filter(batch => batch.group_name === group.name);
          const snapshot = JSON.stringify(groups);
          if (id === renderId && snapshot !== previous) {
            groupProgress(progress,groups,tab === 'Rankings');
            previous = snapshot;
          }
        } finally { refreshing = false; }
      };
      if (tab === 'Rankings') {
        body.append(progress);
        await refresh();
        if (id !== renderId) return;
        content.replaceChildren(body);
        interval = setInterval(() => refresh().catch(() => {}),5000);
        return;
      }
      const [data, examList, roster] = await Promise.all([
        examIds ? table('attempts','select='+attemptFields+'&exam_id=in.('+examIds+')&status=in.(submitted,abandoned)&order=started_at.desc') : [],
        exams(group), table('rosters','select=student_name,group_name,banned&banned=eq.true'+groupFilter(group)),refresh(),
      ]);
      if (id !== renderId) return;
      interval = setInterval(() => refresh().catch(() => {}),5000);
      const overview = element('div',null,body);
      overview.className = 'metric-grid';
      for (const [label,count] of [['Graded',data.filter(a=>a.status==='submitted').length],
        ['Passed',data.filter(a=>a.result==='PASS').length],['Needs review',data.filter(a=>a.result==='BORDERLINE').length]]) {
        const metric = element('div',null,overview);
        element('strong',count,metric);
        element('span',label,metric);
      }
      const lookup = new Map(examList.map(exam=>[exam.id,exam]));
      const controls = element('div',null,body);
      controls.className = 'row';
      const search = element('input',null,controls);
      search.placeholder = 'Search by name or code';
      search.setAttribute('aria-label','Search by name or code');
      const filter = element('select',null,controls);
      filter.setAttribute('aria-label','Filter by status');
      element('option','All statuses',filter).value = '';
      for (const label of ['PASS','FAIL','BORDERLINE','ABANDONED','BANNED']) element('option',label,filter).value = label;
      const list = element('div',null,body);
      const details = element('div',null,body);
      const visible = () => [...data,...roster].filter(a=>matchesAttempt(a,search.value,filter.value));
      const headings = ['Student','Code suffix','Group','Status','Reading %','Writing %','Math %','Result'];
      const values = a => [a.student_name,a.code_label,a.group_name ?? lookup.get(a.exam_id)?.group_name,
        statusLabel(a),a.reading_pct,a.writing_pct,a.math_pct,a.result];
      action('Export Attempts to CSV',controls,()=>saveCsv(headings,visible().filter(a=>a.id).map(values)));
      const render = () => {
        list.replaceChildren();
        rows(list,[...headings,'Detail'],visible().map(a=>{
          const cell = element('div');
          if (a.id) action('View attempt',cell,()=>attemptDetails(a,lookup.get(a.exam_id),details));
          const cells = values(a);
          if (a.id) cells[7]=verdictControl(a);
          return [...cells,cell];
        }));
      };
      search.oninput = filter.onchange = render;
      render();
      const status = element('details',null,body);
      element('summary','Group completion',status);
      status.append(progress);
    } else if (tab === 'Teachers') {
      const data = await exams(group);
      rows(body,['Teacher','Group','Exam'],data.map(e=>[e.teacher,e.group_name,e.title]));
    } else if (tab === 'Students/Bans') {
      const data = await table('rosters','select=id,student_name,group_name,level,teacher_name,banned,ban_reason&order=student_name'+groupFilter(group));
      rows(body,['Student','Group','Level','Teacher','Status','Action'],data.map(s => {
        const control = element('div');
        if (role === 'Admin') {
          const reason = element('input',null,control);
          reason.placeholder = 'Reason';
          reason.setAttribute('aria-label','Reason for '+s.student_name);
          const button = action(s.banned ? 'Unban' : 'Ban',control,async () => {
            if (!reason.value.trim()) throw new Error('Reason required');
            await staffRpc('set_ban',{p_roster:s.id,p_banned:!s.banned,p_reason:reason.value.trim()});
            await show('Students/Bans');
          });
          button.disabled = true;
          reason.oninput = () => { button.disabled = !reason.value.trim(); };
        }
        return [s.student_name,s.group_name,s.level,s.teacher_name,s.banned ? 'BANNED · '+s.ban_reason : 'Active',control];
      }));
    } else if (tab === 'Question Bank') {
      if (role === 'Admin') await questionBank(body,id);
      else element('p','The question bank is available to administrators.',body);
    } else if (tab === 'Logs') {
      const data = role === 'Admin' ? await table('audit','select=at,action,reason,old_result,new_result&order=at.desc&limit=100') : [];
      rows(body,['Time','Action','Reason','Previous result','New result'],data.map(a=>[a.at,a.action,a.reason,a.old_result,a.new_result]));
    } else {
      await settings(body,group);
    }
    if (id === renderId) content.replaceChildren(body);
  } catch {
    if (id !== renderId) return;
    content.textContent = '';
    alert.textContent = message;
  }
}
login();
