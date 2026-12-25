import { schedules } from './schedules.js';
import { examManager, accommodations, teachersDirectory } from './management.js';
import { users } from './users.js';
import { dataManagement } from './data-management.js';
import { showLogs } from './logs.js';
import { passRate, sectionAverages, todayAttendance, groupRates, examRates, pendingNames, resultFilter } from './stats.js';
import { ranking } from './ranking.js';
import { request, rpc } from './api.js';
import { statusLabel, matchesAttempt, csvCell, sectionScore } from './attempts.js';
import { borderline, online } from './rules.js';
import { LIVE_PAGE_SIZES, SNAPSHOT_OVERDUE_SECONDS, flagged as needsAttention, livePageSize } from './monitoring.js';

const tabs = ['Dashboard','Start Exam','Schedules','Live Monitoring','Results','Rankings','Teachers',
  'Students/Bans','Accommodations','Users','Data Management','Question Bank','Snapshots','Logs','Settings'];
const app = document.querySelector('#app');
const alert = document.querySelector('#error');
const roles = ['Admin','Proctor','Teacher'];
const attemptFields = 'id,exam_id,student_name,code_label,status,result,reading_pct,writing_pct,math_pct,warnings,last_seen,started_at,extra_minutes,guard_warnings,guard_reason,guard_paused_at,guard_proctor_required,camera_exempt,mic_exempt';
let session, role, panel, interval, renderId = 0, refreshPromise, requestBadgeTimer;
const SESSION_KEY='jamals_staff_refresh_session_v1';
function storeSession(value){
  session={...value,expires_at:Number(value.expires_at)||Math.floor(Date.now()/1000+(Number(value.expires_in)||3600))};
  if(value.refresh_token)sessionStorage.setItem(SESSION_KEY,JSON.stringify({refresh_token:value.refresh_token}));
}
function clearSession(){session=undefined;sessionStorage.removeItem(SESSION_KEY);}
async function refreshStaffSession(){
  if(refreshPromise)return refreshPromise;
  if(!session?.refresh_token)throw new Error('Staff session expired');
  refreshPromise=(async()=>{
    const next=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}});
    storeSession(next);return session;
  })().finally(()=>{refreshPromise=undefined;});
  return refreshPromise;
}
async function ensureFreshSession(){
  if(!session?.access_token)throw new Error('Staff sign in required');
  if(session.expires_at*1000-Date.now()<120000)await refreshStaffSession();
}
let catalog, selectedGroup, monitorWall, allLiveGroups = true, allTeacherResults = true;
let renderSequence=0, committedId=0, resumePolling;
let loadController, tabTimer, schedulesExam='', schedulesGroup='';
const tabGroups=new Map();
const scopedTabs=new Set(['Dashboard','Start Exam','Live Monitoring','Results','Rankings']);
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
let toastTimer;
function toast(parts) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const node = element('div',null,document.body);
  node.className = 'toast';
  node.setAttribute('role','status');
  for (const part of parts) {
    if (part && typeof part === 'object') element('code',part.code,node);
    else node.append(document.createTextNode(part));
  }
  toastTimer = setTimeout(() => node.remove(), 6000);
  return node;
}
const authorized = () => ({ bearer: session.access_token });
const table = async (name,query,options={}) => {
  await ensureFreshSession();
  const start=performance.now();
  try {return await request('/rest/v1/jamals_'+name+'?'+query,{...authorized(),...options});}
  finally {
    const duration=performance.now()-start;
    if(duration>800)console.warn('Slow staff query',name,Math.round(duration)+'ms');
  }
};
const staffRpc = async (name, params, options={}) => {
  await ensureFreshSession();
  const started=performance.now();
  try {return await rpc(name,params,{...authorized(),...options});}
  finally {
    const duration=performance.now()-started;
    if(duration>800) console.warn('Slow staff request',name,Math.round(duration)+'ms');
  }
};

async function restoreSession(){
  try{
    const saved=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null');
    if(!saved?.refresh_token)return false;
    session={refresh_token:saved.refresh_token};
    await refreshStaffSession();
    role=await staffRpc('role');
    if(!roles.includes(role))throw new Error('Role not allowed');
    shell();
    return true;
  }catch{
    clearSession();
    return false;
  }
}
function login() {
  document.body.classList.remove('staff');
  document.body.classList.add('staff-login');
  monitorWall?.stop();
  clearTimeout(tabTimer);loadController?.abort();
  renderId=++renderSequence;
  clearInterval(interval);
  app.innerHTML = '<h1>Staff sign in</h1><form class="panel stack"><label>Email <input name="email" type="email" autocomplete="username" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label><button class="primary">Login</button></form>';
  app.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    alert.textContent = '';
    try {
      storeSession(await request('/auth/v1/token?grant_type=password', {
        method:'POST', body:Object.fromEntries(new FormData(form)),
      }));
      role = await staffRpc('role');
      if (!roles.includes(role)) throw new Error('Role not allowed');
      shell();
    } catch {
      clearSession();
      alert.textContent = message;
    } finally { button.disabled = false; }
  };
}
function shell() {
  app.replaceChildren();
  const header = element('div', null, app);
  document.body.classList.remove('staff-login');
  document.body.classList.add('staff');
  header.className = 'row staff-header';
  element('h1','Staff portal', header);
  element('span',role,header);
  action('Sign out', header, async () => {
    const options = authorized();
    clearSession();
    clearInterval(requestBadgeTimer);requestBadgeTimer=undefined;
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
  const brand=element('div',null,navigation);brand.className='nav-brand';
  element('span','J',brand).className='brand-mark';
  const brandCopy=element('div',null,brand);brandCopy.className='brand-copy';
  element('strong','JAMALS',brandCopy);element('span','EXAM CONSOLE',brandCopy);
  const navScroll=element('div',null,navigation);navScroll.className='nav-scroll';
  const sections=[
    {label:'WORKSPACE',tabs:['Dashboard']},
    {label:'EXAM OPERATIONS',tabs:['Start Exam','Schedules','Live Monitoring']},
    {label:'INSIGHTS',tabs:['Results','Rankings','Logs']},
    {label:'PEOPLE',tabs:['Students/Bans','Teachers','Accommodations','Users','Data Management']},
    {label:'LIBRARY & SETUP',tabs:['Question Bank','Snapshots']},
  ];
  const glyphs={'Dashboard':'⌂','Start Exam':'▶','Schedules':'▦','Live Monitoring':'◉','Results':'↗','Rankings':'♛',
    'Logs':'≋','Students/Bans':'♙','Teachers':'♧','Accommodations':'♡','Users':'♧','Data Management':'⌘',
    'Question Bank':'▤','Snapshots':'▧','Settings':'⚙'};
  const addTab=(tab,parent)=>{
    const button=element('button',null,parent);button.dataset.tab=tab;
    const icon=element('span',glyphs[tab],button);icon.className='nav-icon';icon.setAttribute('aria-hidden','true');
    element('span',tab,button).className='nav-title';
    button.onclick=()=>{
      openMenu(false,app.classList.contains('menu-open'));
      clearTimeout(tabTimer);loadController?.abort();renderId=++renderSequence;
      for(const item of navigation.querySelectorAll('[data-tab]'))item.removeAttribute('aria-busy');
      button.setAttribute('aria-busy','true');tabTimer=setTimeout(()=>show(tab),150);
    };
    return button;
  };
  for (const section of sections) {
    const group=element('div',null,navScroll);group.className='nav-section';
    element('span',section.label,group).className='nav-label';
    for(const tab of section.tabs)addTab(tab,group);
  }
  const navFooter=element('div',null,navigation);navFooter.className='nav-footer';
  addTab('Settings',navFooter);
  panel = element('section', null, app);
  selectedGroup = '';
  tabGroups.clear();
  allLiveGroups=true;
  allTeacherResults=true;
  catalog = undefined;
  const current = session, initialView=renderId;
  refreshGroups().then(() => { if (session === current && renderId===initialView) show('Dashboard'); })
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
  selectedGroup = catalog.groups.some(group=>group.id===preferred) ? preferred :
    (catalog.groups.find(group=>group.midterm_id || group.final_id) ?? catalog.groups[0])?.id ?? '';
}
const groupAction = (action, group, { name = null, teacher = null, date = null } = {}) =>
  staffRpc('manage_group',{p_action:action,p_group:group,p_name:name,p_teacher:teacher,p_date:date});
const groupExamIds = group => [...new Set([group?.midterm_id,group?.final_id,...(group?.scheduled_exam_ids??[])].filter(Boolean))];
const examQuery = group => groupExamIds(group).join(',');
const groupFilter = group => '&group_name=eq.'+encodeURIComponent(group.name).replaceAll("'","%27");
const exams = (group,options={}) => examQuery(group)
  ? table('exams','select=id,title,level,group_name,teacher,exam_date,enabled,archived_at,question_bank_id&id=in.('+examQuery(group)+')',options)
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
    tabGroups.set('Dashboard',id);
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
    for (const name of ['Foundation','Bootcamp','Pre-SAT','Advanced']) element('option',name,track).value = name;
    track.value = group.track;
    action('Set level',settings,async()=>{
      await staffRpc('group_track',{p_group:group.id,p_track:track.value});
      await refreshGroups();
      await show('Dashboard');
    });
  }
  action('Manage exam dates in Schedules',box,()=>openSchedules('',group.id));
}

function saveCsv(columns, visible, filename = 'jamals-attempts.csv') {
  const data = [columns, ...visible].map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = filename;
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

function barList(parent, title, items, empty='No graded attempts yet.') {
  const card = element('article',null,parent);
  element('h3',title,card);
  if (!items.length) { element('p',empty,card).className='muted'; return card; }
  const list = element('div',null,card);
  list.className = 'bar-list';
  for (const item of items) {
    const row = element('div',null,list);
    row.className = 'bar-row';
    element('span',item.label,row);
    const track = element('div',null,row);
    track.className = 'bar-track';
    const fill = element('div',null,track);
    fill.className = 'bar-fill';
    if (item.value != null && item.value < 60) fill.dataset.tone = item.value >= 50 ? 'warn' : 'bad';
    fill.style.width = '0%';
    requestAnimationFrame(()=>requestAnimationFrame(()=>{ fill.style.width = Math.max(0,Math.min(100,item.value ?? 0))+'%'; }));
    element('b',item.value == null ? '—' : item.value+'%',row);
  }
  return card;
}
function metrics(parent, items) {
  const grid = element('div',null,parent);
  grid.className = 'metric-grid';
  for (const [label,value,tone] of items) {
    const metric = element('div',null,grid);
    if (tone) metric.dataset.tone = tone;
    element('strong',value ?? '—',metric);
    element('span',label,metric);
  }
  return grid;
}
async function dashboardStats(body, group, table, groupExams) {
  const allIds = [...new Set(catalog.groups.flatMap(groupExamIds))];
  const ids = new Set(groupExamIds(group));
  const [roster, attempts] = await Promise.all([
    table('rosters','select=student_name,banned&banned=eq.false'+groupFilter(group)),
    allIds.length ? table('attempts','select=id,exam_id,student_name,status,result,reading_pct,writing_pct,math_pct,started_at&exam_id=in.('+allIds.join(',')+')&order=started_at.desc&limit=2000') : [],
  ]);
  const mine = attempts.filter(a => ids.has(a.exam_id));
  const today = todayAttendance(roster, mine);
  const rate = passRate(mine);
  metrics(body,[['Total students',today.total],['Ready today',today.ready,today.ready?'good':''],['Finished today',today.finished],
    ['Absent today',today.absent,today.absent?'warn':''],['Pass rate · '+group.name,rate==null?'—':rate+'%',rate==null?'':rate>=60?'good':'bad']]);
  const grid = element('div',null,body);
  grid.className = 'dashboard-grid';
  const averages = sectionAverages(mine);
  barList(grid,'Average per section · '+group.name,Object.entries(averages).filter(([,v])=>v!=null).map(([label,value])=>({label,value})));
  barList(grid,'Pass rate per exam',examRates(groupExams,mine).map(r=>({label:r.label+' ('+r.count+')',value:r.rate})));
  if (catalog.groups.length > 1) barList(grid,'Pass rate per group',groupRates(catalog.groups,attempts,groupExamIds).map(r=>({label:r.label+' ('+r.count+')',value:r.rate})));
}

function groupProgress(parent, groups, rankings, pending = new Map()) {
  parent.replaceChildren();
  if (!groups.length) {
    const empty=element('div',null,parent);empty.className='empty-state compact';
    element('span',rankings?'✦':'◷',empty).className='empty-mark';
    element('h3',rankings?'No rankings yet':'No exam activity yet',empty);
    element('p',rankings?'Rankings will appear when student attempts are submitted.':'Results will appear when students complete an exam.',empty);
  }
  for (const group of groups) {
    const card = element('article',null,parent);
    const heading = element('h3',group.group_name+(group.staging_test?' · [TEST]':'')+' ',card);
    element('span',group.completed_at?'❄ Frozen · final standings':'🔒 Locked until group finishes',heading).className=group.completed_at?'frozen-badge':'locked-badge';
    const progress = element('progress',null,card);
    Object.assign(progress,{max:group.total,value:group.finished});
    progress.setAttribute('aria-label',group.group_name+' completion');
    element('p',group.finished+' / '+group.total+' finished',card);
    if (!group.completed_at) {
      element('p','Leaderboard unlocks automatically once everyone in the group finishes',card);
      const names = pending.get(group.group_name);
      if (names?.length) {
        element('small','Waiting for '+names.length+':',card);
        const list = element('div',null,card);
        list.className = 'pending-names';
        for (const name of names.slice(0,40)) element('span',name,list);
        if (names.length > 40) element('span','+'+(names.length-40)+' more',list);
      }
      continue;
    }
    const banner = element('p','Group '+group.group_name+' complete - leaderboard unlocked',card);
    banner.setAttribute('role','status');
    if (rankings) ranking(card,group.rows);
  }
}

async function settings(body,staffRpc=globalRpc,table=globalTable) {
  const policy=element('article',null,body);
  element('h3','Attendance evidence',policy);
  element('p','Snapshots are available during attempts for attendance review. Live video runs separately.',policy);
  if(role!=='Admin')return;
  const lifecycle=element('details',null,body);
  element('summary','Scheduled exam controls',lifecycle);
  const ids=catalog.groups.map(examQuery).filter(Boolean).join(',');
  if(ids){
    lifecycle.addEventListener('toggle',async()=>{
      if(!lifecycle.open||lifecycle.dataset.loaded)return;
      lifecycle.dataset.loaded='true';
      try{
        const data=await table('exams','select=id,title,group_name,archived_at&id=in.('+ids+')&order=title');
        for(const exam of data){
          const row=element('div',null,lifecycle);row.className='row';
          const label=element('span',exam.title+' · '+exam.group_name,row);
          if(!exam.archived_at) action('Archive exam',row,async()=>{
            if(!window.confirm('Archive this exam? Existing grades are retained.'))return;
            await staffRpc('staff_settings',{p_action:'archive',p_id:exam.id});
            label.textContent+=' · Archived';
          });
          action('Clear finished snapshots',row,async()=>{
            if(!window.confirm('Permanently clear saved snapshots for finished attempts in this exam?'))return;
            await staffRpc('staff_settings',{p_action:'clear_snapshots',p_id:exam.id});
          });
        }
      }catch{delete lifecycle.dataset.loaded;alert.textContent=message;}
    });
  } else {
    element('p','No scheduled exams.',lifecycle);
  }
}

async function showDeviceAccommodations(body,staffRpc){
  if(role!=='Admin'){element('p','Device exceptions and requests are managed by administrators.',body);return;}
  await accommodations(body,staffRpc,{element,action,rows});
  const section=element('article',null,body);
  element('h3','Student requests',section);
  element('p','Requests are checked automatically; approving applies to the current attempt and future attempts.',section);
  const list=element('div',null,section);list.setAttribute('aria-live','polite');
  const tabButton=app.querySelector('[data-tab="Accommodations"]');
  const refresh=async()=>{
    const requests=await staffRpc('device_exception_requests',{p_action:'list'});
    const pending=Array.isArray(requests)?requests:[];
    tabButton.textContent='Accommodations'+(pending.length?' · '+pending.length:'');
    list.replaceChildren();
    if(!pending.length){element('p','No pending device requests.',list);return;}
    for(const item of pending){
      const card=element('article',null,list);
      element('strong',item.student_name+' · '+item.group_name,card);
      element('p','Requested: '+[item.camera?'No camera':'',item.mic?'No microphone':''].filter(Boolean).join(' and '),card);
      element('p','Student reason: '+item.student_reason+' — '+item.student_note,card);
      element('p',new Date(item.created_at).toLocaleString('en-GB',{timeZone:'Asia/Tashkent'}),card);
      const row=element('div',null,card);row.className='row';
      action('Approve request',row,async()=>{await staffRpc('device_exception_requests',{p_action:'approve',p_request:item.id,p_note:item.student_note});await refresh();});
      action('Deny request',row,async()=>{await staffRpc('device_exception_requests',{p_action:'deny',p_request:item.id});await refresh();});
    }
  };
  await refresh();
  interval=setInterval(()=>refresh().catch(()=>{}),15000);
}

async function showSnapshots(body,table=globalTable) {
  if(role!=='Admin') {element('p','Attendance snapshots are available to administrators.',body);return;}
  const gallery=element('div',null,body);
  gallery.className='grid';
  const data=await table('evidence','select=attempt_id,updated_at,selfie_data,snapshot_data&order=updated_at.desc&limit=30');
  const attemptIds=data.map(item=>item.attempt_id);
  if(!data.length){element('p','No live attendance snapshots available.',gallery);return;}
  const attempts=await table('attempts','select=id,student_name,exam_id,status&id=in.('+attemptIds.join(',')+')');
  const byId=new Map(attempts.map(attempt=>[attempt.id,attempt]));
  const byExam=new Map(catalog.groups.flatMap(g=>groupExamIds(g).map(id=>[id,g.name])));
  for(const item of data){
    const attempt=byId.get(item.attempt_id);
    if(!attempt) continue;
    const card=element('article',null,gallery);
    element('h3',attempt.student_name,card);
    element('p',byExam.get(attempt.exam_id)??'Exam attendance',card);
    element('time',new Date(item.updated_at).toLocaleString('en-GB',{timeZone:'Asia/Tashkent'}),card);
    evidenceImage(item.selfie_data,'Attendance selfie',card);
    evidenceImage(item.snapshot_data,'Attendance screen snapshot',card);
  }
}

async function attendanceView(body,group,view,staffRpc=globalRpc,table=globalTable) {
  const [scheduleData, initial] = await Promise.all([
    staffRpc('schedules'),
    table('rosters','select=id,student_name&level=eq.Foundation&banned=eq.false&order=student_name'+groupFilter(group)),
  ]);
  const data=scheduleData.rows.filter(row=>row.group_id===group.id);
  let roster=initial;
  const ready=new Map();
  const issued=new Set();
  const setup=element('article',null,body);setup.className='attendance-setup';
  element('h3','Attendance',setup);
  element('p',group.name+' · '+group.track,setup);
  const examField=element('select',null,element('label','Exam ',setup));
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent'}).format(new Date());
  for(const exam of scheduleData.exams) element('option',exam.title,examField).value=exam.id;
  const dateNote=element('p',null,setup);
  action('Open Schedules',setup,()=>openSchedules(examField.value,group.id));
  const selectedSchedule=()=>data.find(row=>row.bank_id===examField.value);
  // The issuance RPC resolves (or creates) the group-specific execution from the
  // selected bank and group; schedules are optional metadata, not prerequisites.
  const executionId=()=>examField.value;

  const rosterNote=element('p',null,setup);
  const mayEnroll=role!=='Teacher' || group.teacher_id===session.user?.id;
  if(mayEnroll){
    const add=element('details',null,setup);
    element('summary','+ Add students',add);
    const names=element('textarea',null,element('label','Student names, one per line',add));
    names.rows=3;
    action('Add to this exam list',add,async()=>{
      const list=names.value.split(/\r?\n/).map(name=>name.trim()).filter(Boolean);
      if (!list.length) return;
      const previous=new Set(roster.map(person=>person.id));
      await staffRpc('enroll_students',{p_group:group.id,p_names:list});
      roster=await table('rosters','select=id,student_name&level=eq.Foundation&banned=eq.false&order=student_name'+groupFilter(group));
      names.value='';
      add.open=false;
      const ids=checked();
      for(const person of roster) if(!previous.has(person.id)) ids.add(person.id);
      render();
    });
  }
  const cards=element('div',null,setup);
  cards.className='attendance-cards';
  const count=element('p',null,setup);
  count.setAttribute('role','status');
  const assignment=element('section',null,body);
  const assignmentBar=element('div',null,body);assignmentBar.className='assignment-bar';
  const tested=new Set();
  function checked(){
    const id=examField.value;
    if(!ready.has(id)) ready.set(id,new Set());
    return ready.get(id);
  }
  const issue=role==='Admin' && action('Assign codes to Ready students',assignmentBar,async()=>{
    const exam=executionId();
    const students=[...checked()].filter(id=>!tested.has(id));
    const codes=await staffRpc('issue_attendance',{p_exam:exam,p_group:group.id,p_students:students});
    issued.add(examField.value);
    assignment.replaceChildren();
    element('h3','Assigned codes',assignment);
    assignment.classList.add('issued-codes');
    const notice=element('p',codes.length===1?'Code assigned to '+codes[0].student_name+': '+codes[0].code:codes.length+' exam codes assigned. The codes are listed below.',assignment);
    notice.className='assignment-success';
    if(codes.length) toast(['Code assigned to '+codes[0].student_name+': ',{code:codes[0].code},codes.length>1?' · +'+(codes.length-1)+' more below':'']);
    rows(assignment,['Student','Exam code'],codes.map(entry=>[entry.student_name,entry.code]));
    action('Download codes',assignment,()=>saveCsv(['Student','Exam code'],codes.map(entry=>[entry.student_name,entry.code])));
    setTimeout(render,0);
  });
  if(issue)issue.className='assign-codes';
  function render(){
    if(view!==renderId) return;
    const ids=checked();
    const locked=issued.has(examField.value);
    rosterNote.textContent=roster.length?'':'Who is taking the exam? Add student names to this group.';
    cards.replaceChildren();
    for(const person of roster){
      const card=element('article',null,cards);
      const icon=element('span',person.student_name.trim()[0].toUpperCase(),card);
      icon.className='attendance-avatar';
      const caption=element('div',null,card);
      element('strong',person.student_name,caption);
      element('small',group.name+' · '+group.track,caption);
      const done=tested.has(person.id);
      const present=ids.has(person.id);
      const state=element('small',done?'Already tested':present?'Ready':'Absent',caption);
      state.dataset.attendance=done?'tested':present?'ready':'absent';
      if (!done) {
        const button=action(present?'−':'+',card,()=>{
          if (present) ids.delete(person.id); else ids.add(person.id);
          render();
        });
        button.setAttribute('aria-label',(present?'Mark absent: ':'Mark ready: ')+person.student_name);
        button.disabled=locked;
      }
    }
    const selected=roster.filter(person=>ids.has(person.id)&&!tested.has(person.id)).length;
    count.textContent=selected+' Ready · '+(roster.length-selected-tested.size)+' Absent · '+tested.size+' Already tested';
    assignmentBar.dataset.summary=count.textContent;
    const schedule=selectedSchedule();
    dateNote.textContent=schedule?.scheduled_date
      ? 'Scheduled: '+schedule.scheduled_date+' '+(schedule.scheduled_time??'Time not set')+' · Asia/Tashkent'
      : 'No date set - start anytime';
    if(issue) issue.disabled=locked||!executionId()||!selected||selected>100;
  }
  async function readTested(){
    const id=examField.value;
    const current=executionId()?await staffRpc('attendance_state',{p_exam:executionId()}):[];
    if(id!==examField.value||view!==renderId) return;
    tested.clear();
    const registered=new Set(roster.map(person=>person.id));
    current.filter(key=>registered.has(key)).forEach(key=>tested.add(key));
    render();
  }
  examField.onchange=()=>{
    assignment.replaceChildren();
    readTested().catch(()=>{alert.textContent=message;});
  };
  await readTested();
}

const globalRpc=staffRpc, globalTable=table;
function openSchedules(exam='',group='') {
  schedulesExam=exam;schedulesGroup=group;
  return show('Schedules');
}
function startRequestNotifications(){
  if(role!=='Admin'||requestBadgeTimer)return;
  const update=async()=>{
    try{
      const requests=await globalRpc('device_exception_requests',{p_action:'list'});
      const tab=app.querySelector('[data-tab="Accommodations"]');
      const title=tab?.querySelector('.nav-title');
      if(title)title.textContent='Accommodations'+(requests?.length?' · '+requests.length:'');
    }catch{/* transient network/auth errors are retried next poll */}
  };
  update();requestBadgeTimer=setInterval(update,15000);
}

async function show(tab) {
  startRequestNotifications();
  clearTimeout(tabTimer);
  loadController?.abort();
  alert.textContent='';
  const controller=new AbortController();loadController=controller;
  let loadingTab=true;
  const options=()=>loadingTab?{signal:controller.signal}:{};
  const staffRpc=(name,params)=>globalRpc(name,params,options());
  const table=(name,query)=>globalTable(name,query,options());
  const exams=group=>examQuery(group)?table('exams','select=id,title,group_name,exam_date,enabled,archived_at,question_bank_id&id=in.('+examQuery(group)+')'):Promise.resolve([]);
  const previousPanel=app.querySelector(':scope > section');
  const pending=element('p','Loading '+tab+'…',previousPanel);pending.className='skeleton';
  const candidate=element('section');
  const panel=candidate;
  let failed=false;

  const previousResume=resumePolling;
  let nextResume, nextWall;
  clearInterval(interval);

  const id = renderId=++renderSequence;
  const group = catalog?.groups.find(group => group.id === (tabGroups.get(tab)??selectedGroup))
    ?? catalog?.groups.find(group=>group.id===selectedGroup);
  const allGroups=(tab==='Live Monitoring'&&allLiveGroups)||(tab==='Results'&&allTeacherResults);
  const liveGroups=allGroups ? (catalog?.groups??[]) : (group?[group]:[]);
  const examIds=liveGroups.map(examQuery).filter(Boolean).join(',');
  const liveLabels=new Map(liveGroups.flatMap(g=>groupExamIds(g).map(id=>[id,g.name])));
  for (const button of app.querySelectorAll('[data-tab]')) {
    if(button.dataset.tab===tab)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
  }
  panel.replaceChildren(element('h2',tab));
  if(scopedTabs.has(tab)&&catalog?.groups.length){
    const filter=element('div',null,panel);
    filter.className='tab-filter';
    const select=element('select',null,element('label','Group ',filter));
    if(tab==='Live Monitoring'||tab==='Results') element('option','All assigned groups',select).value='';
    for(const item of catalog.groups) element('option',item.name,select).value=item.id;
    select.value=allGroups?'':group?.id??'';
    select.onchange=()=>{
      if(tab==='Live Monitoring') allLiveGroups=!select.value;
      if(tab==='Results') allTeacherResults=!select.value;
      if(select.value) tabGroups.set(tab,select.value);
      show(tab);
    };
  }
  const content = element('div',null,panel);
  const loading=element('p','Loading '+tab+'…',content);
  loading.className='skeleton';
  loading.setAttribute('role','status');
  try {
    if (!group && scopedTabs.has(tab) && tab!=='Dashboard') {
      content.replaceChildren();
      if(tab==='Results'||tab==='Rankings'){
        const empty=element('div',null,content);empty.className='empty-state';
        element('span',tab==='Rankings'?'✦':'◷',empty).className='empty-mark';
        element('h3',tab==='Rankings'?'No rankings yet':'No results yet',empty);
        element('p','This view is ready. Results will appear here once groups and student attempts are available.',empty);
      } else element('p',tab==='Start Exam'?'No groups are set up yet. Add a group and enroll students to prepare an exam.':'No groups are available yet.',content);
      return;
    }
    if (tab === 'Live Monitoring') {
      if (!examIds) { content.textContent = 'No exams scheduled.'; return; }
      const widgets = new Map();
      const isLive = tab === 'Live Monitoring';
      const map = element('nav');
      map.className = 'camera-map';
      map.setAttribute('aria-label','Camera map');
      const grid = element('div');
      grid.className = 'cctv-grid';
      const pageKey='jamals_live_page_size';
      const observer = isLive ? (await import('./live.js')).wall(
        async attemptId=>{await ensureFreshSession();return request('/functions/v1/livekit-token',{...authorized(),method:'POST',body:{attemptId}});},
        widgets,{pageSize:livePageSize(localStorage.getItem(pageKey))}
      ) : undefined;
      const liveBar=element('div');
      liveBar.className='live-bar';
      if(observer){
        const pick=element('select',null,element('label','Live video tiles ',liveBar));
        for(const size of LIVE_PAGE_SIZES)element('option',size===50?'50 (low quality, heavy)':String(size),pick).value=String(size);
        pick.value=String(observer.pageSize);
        pick.onchange=()=>{localStorage.setItem(pageKey,pick.value);observer.setPageSize(pick.value);liveSummary();};
      }
      const liveCount=element('span',null,liveBar);
      liveCount.setAttribute('role','status');
      const liveSummary=()=>{
        const all=[...widgets.values()];
        liveCount.textContent=' · '+all.filter(w=>w.online).length+' online · '+all.filter(w=>w.flagged).length+' need attention · '+(observer?.liveCount()??0)+' live now. Others show status and last snapshot.';
      };
      nextWall=observer;
      const cameras=new Map();
      const groupHeadings=new Map();
      function select(card) {
        const expanded = !card.classList.contains('focused');
        for (const sibling of grid.children) sibling.classList.remove('focused','switching');
        for (const [attemptId,widget] of widgets) {
          const focused=expanded&&attemptId===card.dataset.attempt;
          if(widget.focused&&!focused)widget.setLayout?.('camera');
          if(focused&&!widget.focused&&widget.layout==='camera')widget.setLayout?.('split');
          widget.focused=focused;
        }
        observer?.update();
        if (expanded) {
          card.classList.add('focused','switching');
          card.scrollIntoView({block:'nearest'});
          setTimeout(()=>card.classList.remove('switching'),300);
        }
        for (const item of grid.querySelectorAll('.camera-focus')) item.textContent=item.closest('.camera-card').classList.contains('focused')?'Unfocus':'Focus';
      }
      const refresh = async () => {
        const active = await table('attempts','select='+attemptFields+'&exam_id=in.('+examIds+
          ')&status=eq.in_progress&order=student_name&limit=100');
        const attempts = active.sort((a,b)=>(liveLabels.get(a.exam_id)??'').localeCompare(liveLabels.get(b.exam_id)??'')||a.student_name.localeCompare(b.student_name));
        const ids = attempts.filter(online).map(a=>a.id);
        if (id !== renderId) return;
        const [evidence,pauses,accommodationReasons] = ids.length ? await Promise.all([
          table('evidence','select=attempt_id,selfie_flag,updated_at,selfie_at,screen_at&attempt_id=in.('+ids.join(',')+')'),
          isLive ? staffRpc('live_pause_states',{p_attempts:ids}).catch(()=>({})) : {},
          role==='Admin'?staffRpc('accommodation_badges',{p_attempts:ids}).catch(()=>({})) : {},
        ]) : [[],{},{}];
        if (id !== renderId) return;
        // Images are only downloaded for tiles whose snapshot changed.
        const changed=evidence.filter(item=>widgets.get(item.attempt_id)?.evidenceAt!==item.updated_at).map(item=>item.attempt_id);
        const images=changed.length?await table('evidence','select=attempt_id,selfie_data&attempt_id=in.('+changed.join(',')+')').catch(()=>[]):[];
        if (id !== renderId) return;
        const pictures=new Map(images.map(item=>[item.attempt_id,item.selfie_data]));
        if (!grid.isConnected) content.replaceChildren(liveBar,map,grid);
        const lookup = new Map(evidence.map(item=>[item.attempt_id,item]));
        const current = new Set();
        for (const attempt of attempts) {
          const item = lookup.get(attempt.id);
          if (!isLive && !item) continue;
          current.add(attempt.id);
          let widget = widgets.get(attempt.id);
          if (!widget) {
            const groupName=liveLabels.get(attempt.exam_id)??'Group';
            if(!groupHeadings.has(groupName)){
              const heading=element('h3',groupName);
              heading.className='camera-heading';
              const next=[...groupHeadings].find(([name])=>name.localeCompare(groupName)>0)?.[1];
              grid.insertBefore(heading,next??null);
              groupHeadings.set(groupName,heading);
            }
            const card = element('article');
            card.className='camera-card';
            card.title='Click to enlarge';
            card.addEventListener('click',event=>{if(!event.target.closest('button,input,a,select,textarea'))select(card);});
            card.dataset.attempt=attempt.id;
            const later=[...groupHeadings].filter(([name])=>name.localeCompare(groupName)>0)
              .sort(([a],[b])=>a.localeCompare(b))[0]?.[1];
            grid.insertBefore(card,later??null);
            const number=(cameras.get(groupName)??0)+1;
            cameras.set(groupName,number);
            const cam='CAM '+String(number).padStart(2,'0');
            card.dataset.group=groupName;
            const mapButton=element('button',cam,map);
            mapButton.setAttribute('aria-label',cam+' '+attempt.student_name);
            mapButton.onclick=()=>select(card);
            element('small',groupName,card).className='camera-group';
            const title=element('button',cam+' · '+attempt.student_name,card);
            title.className='camera-title';
            title.onclick=()=>select(card);
            const status=element('p',null,card);
            const frame=element('div',null,card);
            frame.className='camera-frame';
            frame.dataset.layout='camera';
            const focusButton=element('button','Focus',card);
            focusButton.type='button';focusButton.className='camera-focus';
            focusButton.onclick=()=>select(card);
            const viewControls=element('div',null,card);
            viewControls.className='camera-view-controls';
            // One layout state drives the frame, every button label and what the
            // tile downloads (screen share only when the layout shows it).
            let setLayout=()=>{};
            if(isLive){
              const switchButton=element('button','Switch to screen',viewControls);
              switchButton.type='button';
              const layoutButtons=[['split','Split'],['camera','Camera'],['screen','Screen']].map(([layout,label])=>{
                const button=element('button',label,viewControls);
                button.type='button';button.dataset.layout=layout;
                button.onclick=()=>setLayout(layout);
                return button;
              });
              setLayout=layout=>{
                frame.dataset.layout=layout;
                if(widget)widget.layout=layout;
                switchButton.textContent=layout==='screen'?'Switch to camera':'Switch to screen';
                for(const button of layoutButtons)button.setAttribute('aria-pressed',String(button.dataset.layout===layout));
                observer?.update();
              };
              switchButton.onclick=()=>setLayout(frame.dataset.layout==='screen'?'camera':'screen');
              for(const button of layoutButtons)button.setAttribute('aria-pressed',String(button.dataset.layout==='camera'));
            }
            const camera=element('video',null,frame);
            const screen=element('video',null,frame);
            for (const video of [camera,screen]) {
              Object.assign(video,{autoplay:true,playsInline:true,muted:true,hidden:true});
            }
            screen.className='camera-pip';
            const images=element('div',null,card);
            images.className='camera-images';
            const live=element('p','Snapshot only',card);
            live.dataset.video='fallback';
            const time=element('time',null,card);
            widget={card,mapButton,status,images,camera,screen,live,time,layout:'camera',setLayout:layout=>setLayout(layout)};
            widgets.set(attempt.id,widget);
            observer?.observe(card);
          }
          const dropped=pauses[attempt.id] || 0;
          widget.online=online(attempt)&&!dropped;
          widget.flagged=needsAttention(attempt);
          widget.card.classList.toggle('attention',widget.flagged);
          widget.mapButton.classList.toggle('attention',widget.flagged);
          if(widget.flagged&&!widget.mapFront){map.prepend(widget.mapButton);widget.mapFront=true;}
          const state=dropped||attempt.guard_paused_at?'PAUSED':widget.online?'ONLINE':'OFFLINE';
          const reasons=[['Camera',1],['Mic',2],['Screen',4]].filter(([,bit])=>dropped&bit).map(([name])=>name);
          widget.status.dataset.state=state;
          const guardKey=JSON.stringify([attempt.guard_reason,attempt.guard_warnings,attempt.guard_paused_at,attempt.guard_proctor_required]);
          if(widget.guardKey!==guardKey){
          widget.guardKey=guardKey;widget.card.querySelector('.guard-badge')?.remove();
          if(attempt.guard_reason){
            const badge=element('div',null,widget.card);badge.className='guard-badge';badge.dataset.severity=attempt.guard_paused_at||attempt.guard_reason==='SCREEN_RECORDING_DETECTED'?'red':'yellow';
            element('strong',attempt.guard_reason.replaceAll('_',' ')+' · '+attempt.guard_warnings+' warnings',badge);
            if(attempt.guard_paused_at&&['Admin','Proctor'].includes(role)){
              // Works for every pause, including system errors (e.g. FACE CHECK UNAVAILABLE).
              const note=element('input',null,badge);note.placeholder='Reason (required)';note.setAttribute('aria-label','Reason to let student continue');
              action('Let student continue',badge,async()=>{const why=note.value.trim();if(why.length<3){note.focus();return;}await staffRpc('guard_staff_resume',{p_attempt:attempt.id,p_reason:why});await refresh();});
            } else if(attempt.guard_proctor_required&&['Admin','Proctor'].includes(role)){
              const note=element('input',null,badge);note.placeholder='Proctor review note';note.setAttribute('aria-label','Proctor review note');
              action('Release pause after review',badge,async()=>{if(note.value.trim().length<3)return;await staffRpc('guard_release',{p_attempt:attempt.id,p_reason:note.value.trim()});await refresh();});
            }
          }
          }
          const category=accommodationReasons[attempt.id];
          const old=(time,seconds)=>!time||Date.now()-Date.parse(time)>seconds*1000;
          widget.status.textContent=[state,...reasons,item?.selfie_flag,
            attempt.camera_exempt?'CAMERA EXEMPT · NO SELFIE/FACE CHECK':null,
            attempt.mic_exempt?'MIC EXEMPT · NO AUDIO':null,
            attempt.extra_minutes?('Accommodation +'+attempt.extra_minutes+' min'+(category?' · '+category:'')):null,
            online(attempt)&&old(item?.selfie_at,SNAPSHOT_OVERDUE_SECONDS)?'Attendance selfie overdue':null].filter(Boolean).join(' · ');
          if (widget.evidenceAt!==item?.updated_at && (!item || pictures.has(attempt.id))) {
            widget.images.replaceChildren();
            evidenceImage(pictures.get(attempt.id),'Attendance selfie',widget.images);
            widget.time.textContent=item?.updated_at
              ? 'Snapshot '+new Date(item.updated_at).toLocaleTimeString('en-GB',{timeZone:'Asia/Tashkent'}) : '';
            widget.evidenceAt=item?.updated_at;
          }
        }
        for (const [attemptId,widget] of widgets) if (!current.has(attemptId)) {
          observer?.remove(widget.card);
          widget.card.remove();
          widget.mapButton.remove();
          widgets.delete(attemptId);
        }
        for(const [name,heading] of groupHeadings) if(![...widgets.values()].some(widget=>widget.card.dataset.group===name)){
          heading.remove();groupHeadings.delete(name);cameras.delete(name);
        }
        observer?.update();
        liveSummary();
        const empty=grid.querySelector('.camera-empty');
        if (widgets.size) empty?.remove();
        else if (!empty) element('p','No active attempts in this group.',grid).className='camera-empty';
      };
      await refresh();
      if (id === renderId) {
        // A poll that hangs (stalled network request) must not freeze the wall:
        // after 20 s the next poll runs anyway, so states update without reload.
        let busySince = 0;
        nextResume=()=>{interval=setInterval(()=>{
          if (busySince && Date.now()-busySince < 20000) return;
          const started = busySince = Date.now();
          refresh().catch(()=>{if (id===renderId) alert.textContent=message;}).finally(()=>{if (busySince===started) busySince=0;});
        },5000);};
      }
      return;
    }
    const body = element('div');
    body.className = tab === 'Rankings' ? 'rankings-view' : tab === 'Results' ? 'results-view' : '';
    if (tab === 'Dashboard') {
      groupControls(body,group);
      if (group) {
        const data = await exams(group);
        await dashboardStats(body,group,table,data);
        const teacher = catalog.teachers.find(person=>person.id===group.teacher_id)?.name;
        element('p','Teacher: '+(teacher ?? data[0]?.teacher ?? 'Unassigned'),body);
        const scheduled=(await staffRpc('schedules')).rows.filter(row=>row.group_id===group.id);
        rows(body,['Exam','Date + Time','Status','Actions'],scheduled.map(entry=>{
          const controls=element('div');
          action('Edit date',controls,()=>openSchedules(entry.bank_id,group.id));
          return [entry.title,entry.scheduled_date?entry.scheduled_date+' '+(entry.scheduled_time?.slice(0,5)??'Time not set'):'—',entry.status,controls];
        }));
      }
    } else if(tab==='Schedules') {
      await schedules(body,staffRpc,{element,action,rows},{exam:schedulesExam,group:schedulesGroup,role,
        changed:()=>refreshGroups()});
    } else if (tab === 'Start Exam') {
      await attendanceView(body,group,id,staffRpc,table);
    } else if (tab === 'Results' || tab === 'Rankings') {
      const progress = element('section');
      progress.setAttribute('aria-label','Group progress');
      let previous;
      let refreshing = false;
      const pendingFor = async batches => {
        const map = new Map();
        await Promise.all(batches.filter(batch=>!batch.completed_at).map(async batch => {
          const owner = catalog.groups.find(entry=>entry.name===batch.group_name);
          if (!owner) return;
          const ids = groupExamIds(owner);
          const [roster,attempts] = await Promise.all([
            table('rosters','select=student_name,banned&banned=eq.false'+groupFilter(owner)),
            ids.length ? table('attempts','select=student_name,status&exam_id=in.('+ids.join(',')+')') : [],
          ]);
          map.set(batch.group_name,pendingNames(roster,attempts));
        }));
        return map;
      };
      const refresh = async () => {
        if (refreshing) return;
        refreshing = true;
        try {
          const groups = (await staffRpc('staff_leaderboards')).filter(batch => liveGroups.some(entry=>entry.name===batch.group_name));
          const pending = tab === 'Rankings' ? await pendingFor(groups) : new Map();
          const snapshot = JSON.stringify([groups,[...pending]]);
          if (id === renderId && snapshot !== previous) {
            groupProgress(progress,groups,tab === 'Rankings',pending);
            previous = snapshot;
          }
        } finally { refreshing = false; }
      };
      if (tab === 'Rankings') {
        if(role==='Admin') action('Remove [TEST] rankings',body,async()=>{
          if(!window.confirm('Remove the tagged podium fixture from rankings?'))return;
          await staffRpc('remove_test_fixtures',{p_kind:'attempts'});
          await refresh();
        });
        body.append(progress);
        await refresh();
        if (id !== renderId) return;
        content.replaceChildren(body);
        nextResume=()=>{interval=setInterval(()=>refresh().catch(()=>{}),5000);};
        return;
      }
      const [data, examList, roster] = await Promise.all([
        examIds ? table('attempts','select='+attemptFields+'&exam_id=in.('+examIds+')&status=in.(submitted,abandoned)&order=started_at.desc') : [],
        Promise.all(liveGroups.map(exams)).then(values=>values.flat()),
        allGroups?[]:table('rosters','select=student_name,group_name,banned&banned=eq.true'+groupFilter(group)),refresh(),
      ]);
      if (id !== renderId) return;
      nextResume=()=>{interval=setInterval(()=>refresh().catch(()=>{}),5000);};
      const overview = element('div',null,body);
      overview.className = 'metric-grid';
      const rate=passRate(data), averages=sectionAverages(data);
      for (const [label,count,tone] of [['Graded',data.filter(a=>a.status==='submitted').length],
        ['Passed',data.filter(a=>a.result==='PASS').length,'good'],['Failed',data.filter(a=>a.result==='FAIL').length,'bad'],
        ['Needs review',data.filter(a=>a.result==='BORDERLINE').length,'warn'],['Pass rate',rate==null?'—':rate+'%'],
        ['Avg Reading',averages.Reading==null?'—':averages.Reading+'%'],['Avg Writing',averages.Writing==null?'—':averages.Writing+'%'],
        ['Avg Math',averages.Math==null?'—':averages.Math+'%']]) {
        const metric = element('div',null,overview);
        if (tone && count) metric.dataset.tone = tone;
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
      const examFilter = element('select',null,controls);
      examFilter.setAttribute('aria-label','Filter by exam');
      element('option','All exams',examFilter).value = '';
      for (const exam of examList) element('option',exam.title+' · '+exam.group_name,examFilter).value = exam.id;
      const list = element('div',null,body);
      const details = element('div',null,body);
      const visible = () => [...data,...roster].filter(a=>matchesAttempt(a,search.value,filter.value)&&resultFilter(a,{exam:examFilter.value}));
      const headings = ['Student','Code suffix','Group','Status','Reading %','Writing %','Math %','Result','Warnings'];
      const values = a => [a.student_name,a.code_label,a.group_name ?? lookup.get(a.exam_id)?.group_name,
        statusLabel(a),a.reading_pct,a.writing_pct,a.math_pct,a.result,(a.warnings??0)+(a.guard_warnings??0)];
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
      search.oninput = filter.onchange = examFilter.onchange = render;
      render();
      const status = element('details',null,body);
      element('summary','Group completion',status);
      status.append(progress);
    } else if (tab === 'Teachers') {
      if(role==='Admin') await teachersDirectory(body,catalog.groups,staffRpc,{element,action,rows});
      else element('p','Teacher assignments are managed by administrators.',body);
    } else if (tab === 'Students/Bans') {
      if(role!=='Admin'){content.textContent='Student bans are managed by administrators.';return;}
      const data = await table('rosters','select=id,student_name,group_name,level,teacher_name,banned,ban_reason&order=student_name');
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
    } else if (tab === 'Accommodations') {
      await showDeviceAccommodations(body,staffRpc);
    } else if (tab === 'Users') {
      if (role === 'Admin') await users(body,catalog.groups,staffRpc,{element,action,rows});
      else element('p','Users is available to administrators.',body);
    } else if (tab === 'Data Management') {
      if(role==='Admin') await dataManagement(body,staffRpc,{element,action,rows});
      else element('p','Data Management is available to administrators.',body);
    } else if (tab === 'Question Bank') {
      if (role === 'Admin') await examManager(body,staffRpc,{element,action,rows},{questions:true});
      else element('p','The question bank is available to administrators.',body);
    } else if (tab === 'Snapshots') {
      await showSnapshots(body,table);
    } else if (tab === 'Logs') {
      if(role==='Admin') await showLogs(body,{table,groups:catalog.groups,groupExamIds,isCurrent:()=>id===renderId},{element,action,rows,saveCsv});
      else element('p','Logs are available to administrators.',body);
    } else {
      await settings(body,staffRpc,table);
    }
    if (id === renderId) content.replaceChildren(body);
  } catch(error) {
    failed=true;
    if (id === renderId && error.name!=='AbortError') alert.textContent=error.staffMessage??'Could not load '+tab+'. Please try again.';
  } finally {
    loadingTab=false;
    pending.remove();
    if(id===renderId && !controller.signal.aborted){
      if(!failed){
        previousPanel.replaceWith(candidate);
        app.dataset.view=tab;
        committedId=id;
        monitorWall?.stop();monitorWall=nextWall;
        resumePolling=nextResume;resumePolling?.();
        for(const button of app.querySelectorAll('[data-tab]'))button.setAttribute('aria-pressed',String(button.dataset.tab===tab));
      }
      if(failed){nextWall?.stop();renderId=committedId;resumePolling=previousResume;resumePolling?.();}
      for(const button of app.querySelectorAll('[data-tab]'))button.removeAttribute('aria-busy');
    } else nextWall?.stop();
  }
}
restoreSession().then(restored=>{if(!restored)login();});
