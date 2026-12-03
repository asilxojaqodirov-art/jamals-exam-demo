import { rpc, request } from './api.js';
import { codePattern, modules, labels, remaining, positionForRpc, demoQuestions } from './flow.js';
import { examTools, videoFor, capture } from './tools.js';

const app = document.querySelector('#app');
const error = document.querySelector('#error');
const fail = () => { error.textContent = 'Xatolik yuz berdi, proktorga murojaat qiling'; };
let attempt, demo, heartbeat, snapshots, camera, screen, stage, clock;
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
const upload = (kind, image, flag) => request('/functions/v1/jamals-evidence', {
  method: 'POST', body: { token: attempt.token, kind, image, flag },
});

function login() {
  page('Student login', '<form><label>Exam code <input name="code" maxlength="8" autocomplete="off" autocapitalize="characters" required></label> <button class="primary">Continue</button></form><div class="row"><button id="demo">Manager demo</button></div>');
  app.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    const p_code = new FormData(event.currentTarget).get('code').trim().toUpperCase();
    if (!codePattern.test(p_code)) return fail();
    button.disabled = app.querySelector('#demo').disabled = true;
    try {
      const session = await rpc('claim', { p_code });
      if (!session.ok) throw new Error('Claim failed');
      attempt = session;
      heartbeat = setInterval(() => { call('heartbeat').catch(fail); }, 5000);
      welcome();
    } catch {
      fail();
      button.disabled = app.querySelector('#demo').disabled = false;
    }
  };
  bind('#demo', () => {
    demo = true;
    attempt = { name: 'Demo Student', group: 'Manager demo', level: 'Advanced SAT', exam: 'Four-question demo', date: 'Practice', teacher: 'Demo Teacher', module: 'eng1' };
    welcome();
  });
}
function welcome() {
  page('Welcome', '<dl></dl><button class="primary">Start</button>');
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
  page('Instructions', '<p>Complete English 1, English 2, the break, Math 1, and Math 2 in order. You can revisit questions within your current module.</p>' +
    (demo ? '<p>This demo has one question per module and skips the exam timers.</p>' :
      '<p>English modules run for at least 32 minutes each. Math modules run for at least 35 minutes each. The break lasts 10 minutes. Closing this page abandons your attempt.</p>') +
    '<button class="primary">Camera check</button>');
  bind('button', cameraCheck);
}
function cameraCheck() {
  page('Camera check', '<p>Camera access is optional and has no effect on your score.</p><div id="preview"></div><div class="row"><button id="camera">Enable camera</button><button id="screen">Share exam tab</button><button class="primary" id="continue">Continue to English 1</button></div><p id="camera-status" role="status"></p>');
  if (demo) {
    app.querySelector('#camera').hidden = app.querySelector('#screen').hidden = true;
  }
  const status = app.querySelector('#camera-status');
  bind('#camera', async () => {
    try {
      camera?.srcObject.getTracks().forEach(track => track.stop());
      camera = videoFor(await navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
      app.querySelector('#preview').replaceChildren(camera);
      status.textContent = 'Camera enabled.';
    } catch { status.textContent = 'No camera available. You can continue.'; }
  });
  bind('#screen', async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, selfBrowserSurface: 'include' });
      if (stream.getVideoTracks()[0].getSettings().displaySurface !== 'browser') {
        stream.getTracks().forEach(track => track.stop());
        status.textContent = 'Choose the exam browser tab.';
        return;
      }
      screen?.srcObject.getTracks().forEach(track => track.stop());
      screen = videoFor(stream);
      status.textContent = 'Tab sharing enabled.';
    } catch { status.textContent = 'Tab sharing was unavailable.'; }
  });
  bind('#continue', async () => {
    if (!demo) {
      const image = capture(camera);
      await upload('selfie', image, image ? 'FACE_CHECK_UNAVAILABLE' : 'NO_CAM').catch(() => {});
      const snapshot = () => {
        const image = capture(screen);
        if (image) upload('screen', image, 'SNAPSHOT').catch(() => {});
      };
      snapshot();
      snapshots = setInterval(snapshot, 10000);
    }
    await question(1);
  });
}

function countdown(button, timer, module) {
  const update = () => {
    const seconds = demo ? 0 : remaining(module, attempt.module_started_at);
    button.disabled = seconds > 0;
    timer.textContent = seconds ? Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0') : '';
    if (!seconds) clearInterval(clock);
    return seconds;
  };
  if (update()) clock = setInterval(update,1000);
}
async function question(position) {
  const module = attempt.module;
  if (module === 'break') {
    page('Break', '<p>' + (demo ? 'Demo break' : '10-minute break') + '</p><p id="timer"></p><button class="primary">Continue to Math 1</button>');
    bind('button', advance);
    countdown(app.querySelector('button'), app.querySelector('#timer'), module);
    return;
  }
  const q = demo ? { ...demoQuestions[module], count: 1, selected: null } :
    await call('question', { p_position: positionForRpc(position) });
  page(labels[module], '<p id="timer"></p><p id="position" class="muted"></p><p id="passage"></p><h2></h2><div class="stack" id="options"></div><div class="row"><button id="back">Back</button><button id="next">Next</button><button id="advance" class="primary"></button></div>');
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
        if (!demo) await call('answer', { p_position: positionForRpc(position), p_selected: index });
        for (const sibling of options.children) sibling.setAttribute('aria-pressed', String(sibling === button));
      } catch { fail(); }
      finally {
        buttons.forEach((button, i) => { button.disabled = state[i]; });
        app.querySelector('#advance').disabled = !demo && remaining(module, attempt.module_started_at) > 0;
      }
    };
    options.append(button);
  });
  bind('#back', () => question(position-1));
  bind('#next', () => question(position+1));
  app.querySelector('#back').disabled = position <= 1;
  app.querySelector('#next').disabled = position >= q.count;
  const finish = app.querySelector('#advance');
  finish.textContent = module === 'math2' ? 'Submit exam' : 'Finish module';
  bind('#advance', advance);
  countdown(finish, app.querySelector('#timer'), module);
  board ??= examTools(module.startsWith('math'), /^advanced sat$/i.test(attempt.level));
  app.querySelector('.panel').append(board);
}
async function advance() {
  if (attempt.module === 'math2') {
    const result = demo ? { result: 'Demo complete' } : await call('submit');
    stage = 'complete';
    clearInterval(heartbeat);
    clearInterval(snapshots);
    for (const video of [camera,screen]) video?.srcObject.getTracks().forEach(track => track.stop());
    page('Result', '<h2></h2><dl></dl>');
    app.querySelector('h2').textContent = result.result;
    for (const key of ['reading','writing','english','math']) {
      if (result[key] == null) continue;
      const label = document.createElement('dt');
      label.textContent = key;
      const value = document.createElement('dd');
      value.textContent = result[key] + '%';
      app.querySelector('dl').append(label,value);
    }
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
