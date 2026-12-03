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
  header.className = 'row';
  element('h1','Staff portal', header);
  element('span',role,header);
  action('Sign out', header, async () => {
    const options = authorized();
    session = undefined;
    login();
    await request('/auth/v1/logout', { method:'POST', ...options });
  });
  const navigation = element('nav', null, app);
  navigation.setAttribute('aria-label','Staff sections');
  for (const tab of tabs) {
    const button = action(tab, navigation, () => show(tab));
    button.dataset.tab = tab;
  }
  panel = element('section', null, app);
  show('Dashboard');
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
const results = () => table('attempts','select='+attemptFields+'&status=in.(submitted,abandoned)&order=started_at.desc');
const exams = () => table('exams','select=id,title,level,group_name,teacher,exam_date,enabled&order=exam_date.desc');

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
  const size = exam?.title.endsWith('Manager demo') ? 2 : 30;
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

async function show(tab) {
  clearInterval(interval);
  const id = ++renderId;
  for (const button of app.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed',String(button.dataset.tab === tab));
  panel.replaceChildren(element('h2',tab));
  const content = element('div','Loading…',panel);
  try {
    if (tab === 'Live Monitoring' || tab === 'Selfies') {
      if (tab === 'Live Monitoring' && (role === 'Admin' || role === 'Proctor')) {
        const approval = element('details',null,panel);
        element('summary','Approve a device exception',approval);
        const picker = element('select',null,approval);
        picker.setAttribute('aria-label','Active attempt');
        const allowed = new Set((await exams()).filter(exam =>
          ['Foundation Midterm · 90 questions','Foundation Midterm · Manager demo'].includes(exam.title)).map(exam => exam.id));
        const active = await table('attempts','select=id,exam_id,student_name&status=eq.in_progress&order=started_at.desc');
        for (const attempt of active.filter(row => allowed.has(row.exam_id))) {
          element('option',attempt.student_name, picker).value = attempt.id;
        }
        const input = element('input',null,approval);
        input.placeholder = 'Reason for exception';
        input.setAttribute('aria-label','Reason for exception');
        const devices = [['Camera',1],['Mic',2],['Screen',4]].map(([device,bit]) => {
          const label = element('label',device+' ',approval);
          const checkbox = element('input',null,label);
          checkbox.type = 'checkbox';
          return [checkbox,bit];
        });
        const output = element('output',null,approval);
        action('Approve and log',approval,async () => {
          const missing = devices.reduce((mask,[checkbox,bit])=>checkbox.checked ? mask|bit : mask,0);
          if (!picker.value || !missing || !input.value.trim()) throw new Error('Incomplete approval');
          await staffRpc('foundation_exception',{p_attempt:picker.value,p_missing:missing,p_reason:input.value.trim()});
          output.textContent = 'Exception approved and logged.';
        });
      }
      const grid = element('div');
      grid.className = 'grid';
      const refresh = async () => {
        const [attempts, evidence] = await Promise.all([
          table('attempts','select='+attemptFields+'&order=started_at.desc&limit=100'),
          table('evidence','select=attempt_id,selfie_data,selfie_flag'+(tab === 'Live Monitoring' ? ',snapshot_data' : '')+'&order=updated_at.desc&limit=100'),
        ]);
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
      const data = await exams();
      rows(body,['Exam','Group','Level','Date','Status'],data.map(e => [e.title,e.group_name,e.level,e.exam_date,e.enabled?'Enabled':'Disabled']));
    } else if (tab === 'Start Exam') {
      const data = (await exams()).filter(exam => exam.title.startsWith('Foundation Midterm · ') && !exam.title.includes('PLACEHOLDERS'));
      const picker = element('select',null,body);
      picker.setAttribute('aria-label','Exam');
      for (const exam of data.filter(exam => exam.enabled)) element('option',exam.title+' · '+exam.exam_date,picker).value = exam.id;
      const count = element('input',null,body);
      Object.assign(count,{ type:'number', value:'1', min:'1', max:'100' });
      count.setAttribute('aria-label','Code count');
      const response = element('output',null,body);
      if (role === 'Admin' || role === 'Proctor') action('Generate codes',body,async () => {
        if (!picker.value || !count.checkValidity()) throw new Error('Invalid request');
        response.textContent = JSON.stringify(await staffRpc('generate_codes',{p_exam:picker.value,p_count:count.valueAsNumber}));
      });
    } else if (tab === 'Results' || tab === 'Rankings') {
      const [data, examList, roster] = await Promise.all([
        results(), exams(), tab === 'Results' ? table('rosters','select=student_name,group_name,banned&banned=eq.true') : [],
      ]);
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
      const score = a => ((a.reading_pct+a.writing_pct)/2+a.math_pct)/2;
      const pool = tab === 'Rankings'
        ? data.filter(a => [a.reading_pct,a.writing_pct,a.math_pct].every(Number.isFinite)).sort((a,b)=>score(b)-score(a))
        : [...data,...roster];
      const visible = () => pool.filter(a=>matchesAttempt(a, search.value,filter.value));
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
          if (tab === 'Results' && a.id) cells[7]=verdictControl(a);
          return [...cells,cell];
        }));
      };
      search.oninput = filter.onchange = render;
      render();
    } else if (tab === 'Teachers') {
      const data = await exams();
      rows(body,['Teacher','Group','Exam'],data.map(e=>[e.teacher,e.group_name,e.title]));
    } else if (tab === 'Students/Bans') {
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
    } else if (tab === 'Question Bank') {
      element('h3','Foundation Midterm',body);
      if (role === 'Admin') {
        const available = (await exams()).find(exam => exam.title === 'Foundation Midterm · 90 questions');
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
