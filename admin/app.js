import { request, rpc } from './api.js';
import { statusLabel, matchesAttempt, csvCell, sectionScore } from './attempts.js';
import { borderline, online } from './rules.js';

const tabs = ['Dashboard','Start Exam','Live Monitoring','Results','Rankings','Teachers',
  'Students/Bans','Question Bank','Selfies','Logs','Settings'];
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
    catch { alert.textContent = message; }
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
  ? table('exams','select=id,title,level,group_name,teacher,exam_date,enabled&id=in.('+examQuery(group)+')')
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
  if (!group.midterm_id) {
    const schedule = element('div',null,box);
    schedule.className = 'row';
    const date = labeled('input','Midterm date',schedule);
    date.type = 'date';
    action('Schedule midterm',schedule,async()=>{
      if (!date.value) return;
      await groupAction('midterm',group.id,{date:date.value});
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
  const [images, audit] = await Promise.all([
    table('evidence','select=selfie_data,selfie_flag&attempt_id=eq.'+attempt.id),
    role === 'Admin' ? table('audit','select=at,action,reason&attempt_id=eq.'+attempt.id+'&order=at.desc') : [],
  ]);
  element('h4','Latest selfie',detail);
  if (images[0]?.selfie_data) evidenceImage(images[0].selfie_data,'Latest selfie',detail);
  else element('p',images[0]?.selfie_flag ?? 'No selfie captured.',detail);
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

async function show(tab) {
  clearInterval(interval);
  const id = ++renderId;
  const group = catalog?.groups.find(group => group.id === selectedGroup);
  const examIds = examQuery(group);
  for (const button of app.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed',String(button.dataset.tab === tab));
  panel.replaceChildren(element('h2',tab));
  const content = element('div','Loading…',panel);
  try {
    if (!group && tab !== 'Dashboard' && tab !== 'Settings') {
      content.textContent = 'Choose a test group first.';
      return;
    }
    if (tab === 'Live Monitoring' || tab === 'Selfies') {
      if (!examIds) { content.textContent = 'No exams scheduled.'; return; }
      const grid = element('div');
      grid.className = 'grid';
      const refresh = async () => {
        const attempts = await table('attempts','select='+attemptFields+'&exam_id=in.('+examIds+')&order=started_at.desc&limit=100');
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
          if (tab === 'Selfies' && !item) continue;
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
        if (!grid.children.length) element('p','No records found.',grid);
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
        exams(group),table('rosters','select=id&level=eq.Foundation&banned=eq.false'+groupFilter(group)),
      ]);
      if (!data.some(exam=>exam.enabled)) element('p','Schedule this group’s midterm in Dashboard first.',body);
      const picker = element('select',null,body);
      picker.setAttribute('aria-label','Exam');
      for (const exam of data.filter(exam => exam.enabled)) element('option',exam.title+' · '+exam.exam_date,picker).value = exam.id;
      const count = element('input',null,body);
      Object.assign(count,{ type:'number', value:String(Math.min(200,Math.max(1,roster.length))), min:'1', max:'200' });
      count.setAttribute('aria-label','Code count');
      const response = element('output',null,body);
      if (role === 'Admin' || role === 'Proctor') action('Generate codes',body,async () => {
        if (!picker.value || !count.checkValidity()) throw new Error('Invalid request');
        response.textContent = JSON.stringify(await staffRpc('generate_codes',{p_exam:picker.value,p_count:count.valueAsNumber}));
      });
    } else if (tab === 'Results' || tab === 'Rankings') {
      const progress = element('section',null,body);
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
      element('h3','Foundation Midterm',body);
      if (role === 'Admin') {
        const available = (await exams(group)).find(exam => exam.id === group.midterm_id);
        const bank = available ? await table('questions','select=section,prompt,options&exam_id=eq.'+available.id+'&order=id.asc') : [];
        rows(body,['Section','Question','A','B','C','D'], bank.map(question =>
          [question.section,question.prompt,...question.options]));
      } else element('p','The question bank is available to administrators.',body);
    } else if (tab === 'Logs') {
      const data = role === 'Admin' ? await table('audit','select=at,action,reason,old_result,new_result&order=at.desc&limit=100') : [];
      rows(body,['Time','Action','Reason','Previous result','New result'],data.map(a=>[a.at,a.action,a.reason,a.old_result,a.new_result]));
    } else {
      element('p','Environment · Staging',body);
      element('p','Signed-in role · '+role,body);
    }
    if (id === renderId) content.replaceChildren(body);
  } catch {
    if (id !== renderId) return;
    content.textContent = '';
    alert.textContent = message;
  }
}
login();
