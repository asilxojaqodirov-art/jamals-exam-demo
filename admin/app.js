import { request, rpc } from './api.js';
import { borderline, online, placeholders } from './rules.js';

const tabs = ['Dashboard','Start Exam','Live Monitoring','Results','Rankings','Teachers',
  'Students/Bans','Question Bank','Selfies','Logs','Settings'];
const app = document.querySelector('#app');
const alert = document.querySelector('#error');
const roles = ['Admin','Proctor','Teacher'];
const attemptFields = 'id,student_name,status,result,reading_pct,writing_pct,math_pct,warnings,last_seen,started_at';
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

async function show(tab) {
  clearInterval(interval);
  const id = ++renderId;
  for (const button of app.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed',String(button.dataset.tab === tab));
  panel.replaceChildren(element('h2',tab));
  const content = element('div','Loading…',panel);
  try {
    if (tab === 'Live Monitoring' || tab === 'Selfies') {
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
      const data = await exams();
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
      let data = await results();
      const score = a => ((a.reading_pct+a.writing_pct)/2+a.math_pct)/2;
      if (tab === 'Rankings') data = data.filter(a => [a.reading_pct,a.writing_pct,a.math_pct].every(Number.isFinite)).sort((a,b) => score(b)-score(a));
      rows(body,['Student','Status','Reading %','Writing %','Math %','Result'],data.map(a =>
        [a.student_name,a.status,a.reading_pct,a.writing_pct,a.math_pct,tab === 'Results' ? verdictControl(a) : a.result]));
    } else if (tab === 'Teachers') {
      const data = await exams();
      rows(body,['Teacher','Group','Exam'],data.map(e=>[e.teacher,e.group_name,e.title]));
    } else if (tab === 'Students/Bans') {
      const data = await table('rosters','select=student_name,group_name,level,teacher_name&order=student_name');
      rows(body,['Student','Group','Level','Teacher'],data.map(s=>[s.student_name,s.group_name,s.level,s.teacher_name]));
      element('p','Ban controls are unavailable in staging.',body);
    } else if (tab === 'Question Bank') {
      element('h3','Foundation Midterm',body);
      element('p','Placeholder questions · 40 items',body);
      const list = element('ol',null,body);
      placeholders.forEach(text=>element('li',text,list));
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
