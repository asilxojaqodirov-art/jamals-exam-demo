import { rpc } from './api.js';
import { codePattern, modules, labels, remaining, positionForRpc } from './flow.js';
import { acquireDevice, canStart, deviceBits, deviceMessage, missingDevices } from './devices.js';
import { examTools, videoFor, capture } from './tools.js';

const app = document.querySelector('#app');
const error = document.querySelector('#error');
const fail = () => { error.textContent = 'Xatolik yuz berdi, proktorga murojaat qiling'; };
let attempt, demo, heartbeat, snapshots, selfies, camera, screen, stage, clock;
let approved = 0, permissionsActive = false, demoQuestions = [], demoSelections = new Map();
const streams = {};
let handleDevices = () => {};
let board;

function page(title, html) {
  clearInterval(clock);
  error.textContent = '';
  app.innerHTML = '<h1></h1><div class="panel">' + html + '</div>';
  app.querySelector('h1').textContent = title;
}
function bind(selector, action) {
  const element = app.querySelector(selector);
  element.addEventListener('click', async () => {
    element.disabled = true;
    error.textContent = '';
    try { await action(); }
    catch { fail(); }
    finally { element.disabled = false; }
  });
}
const call = (name, body, options) => rpc(name, { p_token: attempt.token, ...body }, options);
const upload = (kind, image) => call('foundation_evidence', { p_kind: kind, p_image: image });
const deviceState = (state, missing = missingDevices(streams)) =>
  call('foundation_devices', { p_state: state, p_missing: missing });
const moduleLabel = module => attempt?.foundation ? ({ eng1: 'Reading', eng2: 'Writing', math1: 'Math', break: 'Break' })[module] : labels[module];

function login() {
  page('Student login', '<form><label>Exam code <input name="code" maxlength="8" autocomplete="off" autocapitalize="characters" required></label> <button class="primary">Continue</button></form>');
  app.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    const p_code = new FormData(event.currentTarget).get('code').trim().toUpperCase();
    if (!codePattern.test(p_code)) return fail();
    button.disabled = true;
    try {
      const session = await rpc('claim', { p_code });
      if (!session.ok || !session.foundation) throw new Error('Claim failed');
      attempt = session;
      demo = session.demo;
      heartbeat = setInterval(() => { call('heartbeat').catch(fail); }, 5000);
      welcome();
    } catch {
      fail();
      button.disabled = false;
    }
  };
}
function welcome() {
  page('Welcome', '<dl></dl><button class="primary">Instructions</button>');
  const list = app.querySelector('dl');
  for (const key of ['name','group','level','exam','date','teacher']) {
    const label = document.createElement('dt');
    label.textContent = key[0].toUpperCase()+key.slice(1);
    const value = document.createElement('dd');
    value.textContent = attempt[key] ?? '—';
    list.append(label,value);
  }
  bind('button', instructions);
}
function instructions() {
  page('Instructions', '<p>Complete Reading, Writing, the break, and Math in order. You can revisit questions within your current module.</p>' +
    (demo ? '<p>The manager demo shows the first two questions of each section without timed waits.</p>' :
      '<p>Reading and Writing each run for at least 32 minutes. Math runs for at least 35 minutes. The break lasts 10 minutes. Closing this page abandons your attempt.</p>') +
    '<button class="primary">Device checks</button>');
  bind('button', cameraCheck);
}
function watchTrack(track) {
  for (const event of ['ended','mute','unmute']) track.addEventListener(event, () => handleDevices());
}
function evidenceTimers() {
  const snapshot = (kind, video) => {
    if (!permissionsActive) return;
    const image = capture(video);
    if (image) upload(kind, image).catch(fail);
  };
  snapshot('selfie', camera);
  snapshot('screen', screen);
  clearInterval(snapshots);
  clearInterval(selfies);
  snapshots = setInterval(() => snapshot('screen',screen), 10000);
  selfies = setInterval(() => snapshot('selfie',camera), 30000);
}
function renderResult(result) {
  stage = 'complete';
  permissionsActive = false;
  handleDevices = () => {};
  clearInterval(heartbeat);
  clearInterval(snapshots);
  clearInterval(selfies);
  Object.values(streams).forEach(stream => stream.getTracks().forEach(track => track.stop()));
  page('Result', '<h2></h2><dl></dl>');
  app.querySelector('h2').textContent = result.result;
  for (const key of ['reading','writing','english','math']) {
    if (result[key] == null) continue;
    const label = document.createElement('dt');
    label.textContent = key === 'english' ? 'Reading + Writing average' : key[0].toUpperCase()+key.slice(1);
    const value = document.createElement('dd');
    const size = demo ? 2 : 30;
    value.textContent = result[key] + '%' + (key === 'english' ? '' : ' · '+Math.round(result[key]*size/100)+'/'+size);
    app.querySelector('dl').append(label,value);
  }
}
function cameraCheck(resume) {
  page(resume ? 'Exam paused' : 'Device checks', '<div id="checks" class="stack"></div><p id="device-error" role="alert"></p><div class="row"><button id="approval">Check for proctor approval</button><button class="primary" id="start">Start</button></div>');
  const start = app.querySelector('#start');
  start.textContent = resume ? 'Resume' : 'Start';
  const checks = app.querySelector('#checks');
  for (const device of Object.keys(deviceBits)) {
    const row = document.createElement('div');
    row.className = 'row';
    const status = document.createElement('strong');
    status.dataset.device = device;
    const button = document.createElement('button');
    button.id = 'enable-'+device;
    button.textContent = 'Allow '+device;
    row.append(status, button);
    checks.append(row);
    bind('#'+button.id, async () => {
      try {
        const stream = await acquireDevice(device);
        streams[device]?.getTracks().forEach(track => track.stop());
        streams[device] = stream;
        stream.getTracks().forEach(watchTrack);
        if (device === 'Camera') camera = videoFor(stream);
        if (device === 'Screen') screen = videoFor(stream);
      } catch { /* The permission row shows the denied state. */ }
      update();
    });
  }
  function update() {
    const missing = missingDevices(streams);
    for (const node of checks.querySelectorAll('[data-device]')) {
      const bit = deviceBits[node.dataset.device];
      node.textContent = node.dataset.device + ': ' +
        (missing & bit ? (approved & bit ? 'DENIED · EXCEPTION APPROVED' : 'DENIED') : 'GRANTED');
    }
    start.disabled = !canStart(missing, approved);
    app.querySelector('#device-error').textContent = start.disabled ? deviceMessage : '';
  }
  handleDevices = update;
  bind('#approval', async () => {
    const status = await deviceState('status');
    if (status.result) return renderResult(status);
    approved = status.exception;
    update();
  });
  start.onclick = async () => {
    if (!canStart(missingDevices(streams),approved)) return update();
    start.disabled = true;
    try {
      const ready = await deviceState('ready');
      if (ready.result) return renderResult(ready);
      attempt.module_started_at = ready.module_started_at;
      permissionsActive = true;
      evidenceTimers();
      handleDevices = monitorDevices;
      if (demo && !demoQuestions.length) demoQuestions = await call('foundation_demo',{p_complete:false});
      await question(resume ?? 1);
      await monitorDevices();
    } catch {
      fail();
      if (start.isConnected) update();
    }
  };
  update();
}
let currentPosition = 1;
async function monitorDevices() {
  if (!permissionsActive || canStart(missingDevices(streams),approved)) return;
  permissionsActive = false;
  const position = currentPosition;
  page('Exam paused', '<p>A required device disconnected. Recording the interruption…</p>');
  const report = async () => {
    try {
      const result = await deviceState('drop',missingMask);
      if (result.result) return renderResult(result);
      cameraCheck(position);
    } catch {
      fail();
      const retry = app.querySelector('#retry-drop');
      if (retry) return;
      const button = document.createElement('button');
      button.id = 'retry-drop';
      button.textContent = 'Retry';
      app.querySelector('.panel').append(button);
      bind('#retry-drop',report);
    }
  };
  const missingMask = missingDevices(streams);
  handleDevices = () => {};
  await report();
}

function countdown(button, timer, module) {
  const warning = document.createElement('p');
  warning.setAttribute('role','status');
  warning.className = 'timer-warning';
  timer.after(warning);
  const update = () => {
    const seconds = demo ? 0 : remaining(module, attempt.module_started_at);
    button.disabled = seconds > 0;
    timer.textContent = seconds ? Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0') : '';
    const text = module === 'break' || !seconds ? '' :
      seconds <= 60 ? '1 minute or less remaining' : seconds <= 300 ? '5 minutes or less remaining' : '';
    if (warning.textContent !== text) warning.textContent = text;
    if (!seconds) clearInterval(clock);
    return seconds;
  };
  if (update()) clock = setInterval(update,1000);
}
async function question(position) {
  if (!permissionsActive) return;
  currentPosition = position;
  const module = attempt.module;
  if (module === 'break') {
    page('Break', '<p>' + (demo ? 'Demo break' : 'Math starts after the 10-minute break.') + '</p><p id="timer"></p><button class="primary">Continue to Math</button>');
    bind('button', advance);
    countdown(app.querySelector('button'), app.querySelector('#timer'), module);
    return;
  }
  const selectionKey = module + ':' + position;
  const q = demo ? { ...demoQuestions.find(q => q.module === module && q.position === position - 1), count: 2, selected: demoSelections.get(selectionKey) } :
    await call('question', { p_position: positionForRpc(position) });
  if (!permissionsActive) return;
  page(moduleLabel(module), '<p id="timer"></p><p id="position" class="muted"></p><p id="passage"></p><h2></h2><div class="stack" id="options"></div><div class="row"><button id="back">Back</button><button id="next">Next</button><button id="advance" class="primary"></button></div>');
  app.querySelector('#position').textContent = 'Question ' + position + ' of ' + q.count;
  app.querySelector('#passage').textContent = q.passage ?? '';
  app.querySelector('h2').textContent = q.prompt;
  const options = app.querySelector('#options');
  q.options.forEach((option, index) => {
    const button = document.createElement('button');
    button.textContent = 'ABCD'[index] + '. ' + option;
    button.setAttribute('aria-pressed', String(q.selected === index));
    button.onclick = async () => {
      const buttons = Array.from(app.querySelectorAll('button'));
      const state = buttons.map(button => button.disabled);
      buttons.forEach(button => { button.disabled = true; });
      error.textContent = '';
      try {
        if (!permissionsActive) return;
        if (demo) demoSelections.set(selectionKey,index);
        else await call('answer', { p_position: positionForRpc(position), p_selected: index });
        for (const sibling of options.children) sibling.setAttribute('aria-pressed', String(sibling === button));
      } catch { fail(); }
      finally {
        buttons.forEach((button, i) => { button.disabled = state[i]; });
        const advanceButton = app.querySelector('#advance');
        if (advanceButton && options.isConnected) advanceButton.disabled = !demo && remaining(module, attempt.module_started_at) > 0;
      }
    };
    options.append(button);
  });
  bind('#back', () => question(position-1));
  bind('#next', () => question(position+1));
  app.querySelector('#back').disabled = position <= 1;
  app.querySelector('#next').disabled = position >= q.count;
  const finish = app.querySelector('#advance');
  finish.textContent = module === 'math1' ? 'Submit exam' : 'Finish module';
  bind('#advance', advance);
  countdown(finish, app.querySelector('#timer'), module);
  board ??= examTools(module.startsWith('math'), /^advanced sat$/i.test(attempt.level));
  app.querySelector('.panel').append(board);
}
async function advance() {
  if (!permissionsActive) return;
  if (attempt.module === 'math1') {
    const result = demo ? await call('foundation_demo_score', {
      p_choices: ['eng1','eng2','math1'].flatMap(section =>
        [1,2].map(position => demoSelections.get(section+':'+position) ?? -1)),
    }) : await call('submit');
    renderResult(result);
    return;
  }
  const module = demo ? modules[modules.indexOf(attempt.module)+1] : await call('advance');
  attempt.module = module;
  attempt.module_started_at = demo ? null : (await call('resume')).module_started_at;
  board = undefined;
  await question(1);
}
window.addEventListener('pagehide', () => {
  if (attempt?.token && stage !== 'complete') call('abort', { p_reason: 'window_close' }, { keepalive: true }).catch(() => {});
});
login();
