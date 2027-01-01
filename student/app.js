import { examGuard } from './guard.js';
import { nativeShell } from './native.js';
import { ranking } from './ranking.js';
import { publisher } from './live.js';
import { SNAPSHOT_INTERVAL_MS } from './monitoring.js';
import { rpc, request } from './api.js';
import { codePattern, remaining, positionForRpc, saveOptimistically } from './flow.js';
import { acquireDevice, canStart, deviceBits, deviceMessage, missingDevices } from './devices.js';
import { examTools, videoFor, capture } from './tools.js';
import { primeSound, showResultEffects } from './celebrate.js';
import { proctoring, micMeter, networkWatch } from './proctor.js';

const app = document.querySelector('#app');
const error = document.querySelector('#error');
const fail = () => { error.textContent = 'Xatolik yuz berdi, proktorga murojaat qiling'; };
let attempt, heartbeat, selfies, camera, screen, stage, clock, requestPoll;
let permissionsActive = false;
const streams = {};
let handleDevices = () => {};
let board, micGrace, liveMedia;
let appVersion;
const updateNotice=document.createElement('aside');
updateNotice.hidden=true;updateNotice.setAttribute('role','status');
updateNotice.textContent='A Student web update is ready. It will install automatically when your exam session ends.';
document.body.append(updateNotice);
async function checkForUpdates(){
  try{
    const response=await fetch('./version.json?check='+Date.now(),{cache:'no-store'});
    if(!response.ok)return;
    const latest=(await response.json()).version;
    if(!appVersion){appVersion=latest;return;}
    if(latest!==appVersion){
      if(permissionsActive){updateNotice.hidden=false;return;}
      location.reload();
    }
  }catch{/* Offline: retry on next interval. */}
}
checkForUpdates();setInterval(checkForUpdates,60000);

function page(title, html) {
  clearInterval(clock);
  clearInterval(requestPoll);
  error.textContent = '';
  app.dataset.screen=title.toLowerCase().replaceAll(/[^a-z0-9]+/g,'-');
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
const edge = (name, body) => request('/functions/v1/'+name,{method:'POST',body:{token:attempt.token,...body}});
const upload = (kind, image) => edge('jamals-evidence',{kind,image});
const exemptionMask=()=>((attempt?.camera_exempt?deviceBits.Camera:0)|(attempt?.mic_exempt?deviceBits.Mic:0));
const requiredMissing=()=>missingDevices(streams)&~exemptionMask();
const deviceState = (state, missing = requiredMissing()) =>
  call('foundation_devices', { p_state: state, p_missing: missing });
const softLog=(kind,detail={})=>{if(attempt?.token&&stage!=='complete')call('proctor_log',{p_kind:kind,p_detail:detail}).catch(()=>{});};
const guard=examGuard({log:softLog,active:()=>permissionsActive&&stage!=='complete',sessionActive:()=>!!attempt?.token&&stage!=='complete',video:()=>camera,
 report:(action,reason=null,event=null)=>call('guard',{p_action:action,p_reason:reason,p_event:event}),
 abort:(reason,keepalive)=>abortAttempt(reason,keepalive),resumed:async state=>{attempt.module_started_at=state.module_started_at;await question(currentPosition);}});
const native=nativeShell({event:reason=>guard.event(reason),recording:active=>guard.recording(active),abort:abortAttempt});
const proctor=proctoring({active:()=>permissionsActive&&stage!=='complete',log:softLog,native:native.available});
let networkPaused=false;
const network=networkWatch({
  probe:()=>call('guard',{p_action:'status'}),
  onDrop:()=>networkPause(),
  onRestore:ms=>networkResume(ms),
});
function networkPause(){
  if(!permissionsActive||stage==='complete')return;
  permissionsActive=false;networkPaused=true;
  liveMedia?.stop();
  handleDevices=()=>{};
  page('Exam paused','<p>Your connection dropped. Answers you already chose are saved on the server.</p><p>The exam resumes automatically as soon as you are back online. Do not close this window.</p>');
}
async function networkResume(ms){
  if(!networkPaused)return;
  networkPaused=false;
  softLog('NETWORK_DROP',{seconds:Math.round(ms/1000)});
  try{
    const status=await deviceState('status');
    if(status.status!=='in_progress'){if(status.result)renderResult(status);return;}
    if(!canStart(requiredMissing())){cameraCheck(currentPosition);return;}
    permissionsActive=true;
    liveMedia?.stop();
    liveMedia=publisher(()=>edge('livekit-token'),streams,()=>permissionsActive);
    handleDevices=monitorDevices;
    await question(currentPosition);
    await monitorDevices();
  }catch{cameraCheck(currentPosition);}
}
let aborting, abortToken;
async function abortAttempt(reason,keepalive=false,token=attempt?.token){
 if(!token||stage==='complete')return;
 if(!aborting||abortToken!==token){abortToken=token;aborting=rpc('abort',{p_token:token,p_reason:reason},{keepalive}).then(result=>{
   if(token===attempt?.token){renderResult(result);}return result;
 }).catch(error=>{aborting=undefined;throw error;});}
 return aborting;
}
const moduleLabel = module => ({ eng1: 'Reading', eng2: 'Writing', math1: 'Math', break: 'Break' })[module];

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
      await native.prepare(attempt.token);
      leaveExam.hidden=false;
      heartbeat = setInterval(() => { call('heartbeat').then(()=>network.heartbeatOk(),()=>network.heartbeatFailed()); }, 5000);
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
  if(attempt.camera_exempt||attempt.mic_exempt){
    const note=document.createElement('p');note.className='muted';
    note.textContent='Admin-approved device exceptions: '+[attempt.camera_exempt?'camera (no camera attendance selfie or face checks)':'',attempt.mic_exempt?'microphone (no audio monitoring)':''].filter(Boolean).join('; ')+'.';
    list.after(note);
  }
  bind('button', instructions);
}
function instructions() {
  page('Instructions', '<p>Complete Reading, Writing, the break, and Math in order. You can revisit questions within your current module.</p>' +
    '<p>Reading and Writing each run for at least 32 minutes. Math runs for at least 35 minutes. The break lasts 10 minutes. Closing this page abandons your attempt.</p>' +
    '<button class="primary">Device checks</button>');
  bind('button', cameraCheck);
}
function useStream(device, stream) {
  if (device === 'Mic') {
    clearTimeout(micGrace);
    micGrace = undefined;
  }
  streams[device]?.getTracks().forEach(track => track.stop());
  streams[device] = stream;
  for (const track of stream.getTracks()) {
    if (device === 'Mic') {
      track.addEventListener('ended', () => recoverMic(stream), { once:true });
    } else {
      for (const event of ['ended','mute','unmute']) track.addEventListener(event, () => handleDevices());
    }
  }
  if (device === 'Mic') proctor.attachMic(stream);
  if (device === 'Camera') camera = videoFor(stream);
  if (device === 'Screen') screen = videoFor(stream);
  liveMedia?.update();
}
function recoverMic(previous) {
  if (previous !== streams.Mic || stage === 'complete') return;
  if (!permissionsActive) return handleDevices();
  const timer = setTimeout(() => {
    micGrace = undefined;
    handleDevices();
  }, 5000);
  micGrace = timer;
  acquireDevice('Mic').then(stream => {
    if (micGrace !== timer || previous !== streams.Mic ||
        (missingDevices({Mic:stream}) & deviceBits.Mic)) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    useStream('Mic',stream);
    handleDevices();
  }).catch(() => {});
}
async function uploadFrame(kind,video) {
  for (let tries=0; tries<20; tries++) {
    const image = capture(video);
    if (image) {
      await upload(kind,image);
      return;
    }
    await new Promise(resolve => setTimeout(resolve,100));
  }
  throw new Error('Capture unavailable');
}
function evidenceTimers() {
  clearInterval(selfies);
  if(attempt?.camera_exempt)return;
  const snapshot = (kind,video) => {
    if (permissionsActive) uploadFrame(kind,video).catch(()=>{ if (!network.down) pauseConnection(true); });
  };
  clearInterval(selfies);
  selfies = setInterval(() => snapshot('selfie',camera), SNAPSHOT_INTERVAL_MS);
}
function pauseConnection(snapshotMissing=false) {
  if (!permissionsActive) return;
  permissionsActive = false;
  liveMedia?.stop();
  handleDevices = () => {};
  cameraCheck(currentPosition);
  if(snapshotMissing) error.textContent='Snapshot missing. Restore your devices or connection, then resume.';
  else fail();
}
const savedResultKey = 'jamals-staging-own-result';
function showLeaderboard(parent, group) {
  parent.replaceChildren();
  const add = (tag,text,target=parent) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    target.append(node);
    return node;
  };
  if (!group?.completed_at) {
    add('p','Leaderboard unlocks once everyone in your group finishes');
    if (!group) return;
    add('p',group.finished+' / '+group.total+' finished');
    return;
  }
  add('h3','Leaderboard unlocked');
  ranking(parent,group.rows,group.own_attempt_id);
}
// fresh: the student just pressed Submit, so play the animation and sound.
// Restored or automatic results show the static version without sound.
function renderResult(result, fresh = false) {
  stage = 'complete';
  guard.stop();proctor.stop();network.reset();leaveExam.hidden=true;native.clear().catch(()=>{});
  clearTimeout(micGrace);
  micGrace = undefined;
  permissionsActive = false;
  liveMedia?.stop();
  handleDevices = () => {};
  clearInterval(heartbeat);
  clearInterval(selfies);
  Object.values(streams).forEach(stream => stream.getTracks().forEach(track => track.stop()));
  try {
    sessionStorage.setItem(savedResultKey,JSON.stringify({ token:attempt.token,result }));
  } catch { /* The result is available in the current page. */ }
  page('Result', '<div class="result-summary"><h2></h2><p>Passing requires at least 60% in the Reading and Writing average and at least 60% in Math.</p></div><dl class="result-scores"></dl><section id="leaderboard" aria-label="Group leaderboard"></section>');
  app.querySelector('.panel').classList.add('result-panel');
  app.querySelector('.result-summary h2').classList.add('result-verdict');
  const leaderboard = app.querySelector('#leaderboard');
  showLeaderboard(leaderboard,null);
  let previous;
  const refresh = async () => {
    if (!leaderboard.isConnected) return;
    try {
      const group = await call('student_leaderboard');
      const snapshot = JSON.stringify(group);
      if (group && snapshot !== previous) {
        showLeaderboard(leaderboard,group);
        previous = snapshot;
      }
      if (group?.completed_at) return;
    } catch { /* Keep the student's result visible during a retry. */ }
    setTimeout(refresh,5000);
  };
  refresh();
  app.querySelector('h2').textContent = result.result;
  app.querySelector('.result-panel').dataset.result = String(result.result ?? '').toLowerCase();
  for (const key of ['reading','writing','english','math']) {
    if (result[key] == null) continue;
    const label = document.createElement('dt');
    label.textContent = key === 'english' ? 'Reading + Writing average' : key[0].toUpperCase()+key.slice(1);
    const value = document.createElement('dd');
    const card=document.createElement('div');card.className='score-card';
    const size = 30;
    const pct = Math.round(Number(result[key])*10)/10;
    value.textContent = pct + '%' + (key === 'english' ? '' : ' · '+Math.round(result[key]*size/100)+'/'+size);
    const bar = document.createElement('div');
    bar.className = 'score-bar';
    bar.dataset.pass = String(pct >= 60);
    const fill = document.createElement('span');
    fill.style.width = '0%';
    bar.append(fill);
    requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = Math.min(100,Math.max(0,pct)) + '%'; }));
    card.append(label,value,bar);app.querySelector('dl').append(card);
  }
  showResultEffects(app.querySelector('.result-panel'),result.result,{fresh});
}
function cameraCheck(resume) {
  page(resume ? 'Exam paused' : 'Device checks', '<div id="checks" class="stack"></div><p id="device-error" role="alert"></p><div class="row"><button class="primary" id="start">Start</button></div>');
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
    const exempt=(exemptionMask()&deviceBits[device])!==0;
    button.textContent = exempt?'Not required (Admin approved)':'Allow '+device;
    button.disabled=exempt;
    row.append(status, button);
    checks.append(row);
    bind('#'+button.id, async () => {
      try {
        if(exemptionMask()&deviceBits[device])return;
        const stream = await acquireDevice(device);
        useStream(device,stream);
      } catch { /* The permission row shows the denied state. */ }
      update();
    });
  }
  if(!attempt?.mic_exempt)checks.after(micMeter());
  const requestBox=document.createElement('details');
  requestBox.className='device-request';
  requestBox.innerHTML='<summary>Missing a camera or microphone? Request an exception</summary><div class="row"><label><input type="checkbox" name="camera"> Request no-camera exception</label><label><input type="checkbox" name="mic"> Request no-microphone exception</label></div><label>Reason <select name="reason"><option value="">Choose a reason</option><option>Medical</option><option>Learning support</option><option>Other</option></select></label><label>Explain your request <textarea name="note" maxlength="400" required></textarea></label><button type="button">Send request to Admin</button><p role="status"></p>';
  app.querySelector('.panel').append(requestBox);
  const requestButton=requestBox.querySelector('button');
  const requestMessage=requestBox.querySelector('[role=status]');
  requestButton.onclick=async()=>{
    const cameraRequested=requestBox.querySelector('[name=camera]').checked;
    const micRequested=requestBox.querySelector('[name=mic]').checked;
    const reason=requestBox.querySelector('[name=reason]').value;
    const note=requestBox.querySelector('[name=note]').value.trim();
    if((!cameraRequested&&!micRequested)||!reason||!note){requestMessage.textContent='Select at least one device, a reason, and explain the request.';return;}
    requestButton.disabled=true;
    try{
      await call('device_exception_requests',{p_action:'request',p_camera:cameraRequested,p_mic:micRequested,p_reason:reason,p_note:note});
      requestMessage.textContent='Request sent. You can start as soon as an Admin approves it.';
      const check=async()=>{
        try{
          const state=await call('device_exception_requests',{p_action:'status'});
          if(state.status==='approved'){
            attempt.camera_exempt=state.camera_exempt;attempt.mic_exempt=state.mic_exempt;
            requestMessage.textContent='Approved. Your device list is updated; press Start when ready.';update();clearInterval(requestPoll);
          }else if(state.status==='denied'){
            requestMessage.textContent='Request not approved. Please connect a device or contact your Admin.';clearInterval(requestPoll);
          }else requestMessage.textContent='Request pending Admin review…';
        }catch{/* Remain pending and retry shortly. */}
      };
      await check();requestPoll=setInterval(check,7000);
    }catch{requestMessage.textContent='Could not send the request. Check the connection and retry.';}
    finally{requestButton.disabled=false;}
  };
  let starting = false;
  function update() {
    const missing = missingDevices(streams);
    for (const node of checks.querySelectorAll('[data-device]')) {
      const bit = deviceBits[node.dataset.device];
      node.textContent = node.dataset.device + ': ' +
        ((exemptionMask()&bit)?'EXEMPTED BY ADMIN':missing & bit ? 'NOT GRANTED' : 'GRANTED');
    }
    const required=requiredMissing();
    start.disabled = starting || !canStart(required);
    app.querySelector('#device-error').textContent = !canStart(required) ? deviceMessage : '';
  }
  handleDevices = update;
  start.onclick = async () => {
    proctor.requestFullscreen();
    if (starting || !canStart(requiredMissing())) return update();
    starting = true;
    update();
    try {
      if(!attempt.camera_exempt&&!await guard.check()){error.textContent='Show one face to the camera before starting.';starting=false;update();return;}
      const ready = await deviceState('ready');
      if (ready.result) return renderResult(ready);
      attempt.module_started_at = ready.module_started_at;
      if(!attempt.camera_exempt)await uploadFrame('selfie',camera);
      const state = await call('resume');
      const position = state.module === attempt.module ? resume ?? 1 : 1;
      attempt.module = state.module;
      attempt.module_started_at = state.module_started_at;
      if (!canStart(requiredMissing())) {
        permissionsActive = true;
        await monitorDevices();
        return;
      }
      await native.lock();
      permissionsActive = true;
      liveMedia?.stop();
      liveMedia = publisher(() => edge('livekit-token'),streams,()=>permissionsActive);
      evidenceTimers();
      if(!attempt.camera_exempt)guard.start();
      handleDevices = monitorDevices;
      await question(position);
      await monitorDevices();
    } catch {
      fail();
      if (start.isConnected) { starting = false; update(); }
    }
  };
  update();
}
let currentPosition = 1;
async function monitorDevices() {
  const missingMask = requiredMissing() & (micGrace === undefined ? 7 : ~deviceBits.Mic);
  if (!permissionsActive || canStart(missingMask)) return;
  permissionsActive = false;
  liveMedia?.stop();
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
  handleDevices = () => {};
  await report();
}

function countdown(button, timer, module) {
  const warning = document.createElement('p');
  warning.setAttribute('role','status');
  warning.className = 'timer-warning';
  timer.after(warning);
  const update = () => {
    const seconds = remaining(module, attempt.module_started_at);
    button.disabled = false;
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
  if (!permissionsActive || guard.paused) return;
  currentPosition = position;
  const module = attempt.module;
  if (module === 'break') {
    page('Break', '<p class="break-label">Break time · Math starts next</p><p id="timer"></p><p class="muted">Stretch, drink some water, and stay near your device. Your camera stays on.</p><button class="primary">Continue to Math</button>');
    bind('button', advance);
    countdown(app.querySelector('button'), app.querySelector('#timer'), module);
    return;
  }
  const q = await call('question', { p_position: positionForRpc(position) });
  if (!permissionsActive) return;
  page(moduleLabel(module), '<div class="exam-topbar"><div class="exam-context"><small id="exam-title"></small><strong></strong></div><div class="exam-clock"><small>TIME LEFT</small><p id="timer"></p></div><div class="exam-progress"><span id="position" class="muted"></span><progress id="module-progress"></progress></div></div><p id="passage"></p><h2></h2><div class="stack answer-options" id="options"></div><p id="sync-status" role="status" class="muted"></p><div class="row question-actions"><button id="back">Back</button><button id="next">Next</button><button id="advance" class="primary"></button></div>');
  app.querySelector('.exam-context strong').textContent=moduleLabel(module);
  app.querySelector('#exam-title').textContent=attempt.exam??'JAMALS EXAM';
  app.querySelector('#position').textContent = 'Question ' + position + ' of ' + q.count;
  const moduleProgress=app.querySelector('#module-progress');moduleProgress.max=q.count;moduleProgress.value=position;
  // No mic level on the exam screen: students must not see that audio is being picked up.
  // Silence is still detected and logged for staff, who see the volume bar on Live Monitoring.
  app.querySelector('#passage').textContent = q.passage ?? '';
  app.querySelector('h2').textContent = q.prompt;
  const options = app.querySelector('#options');
  const syncStatus=app.querySelector('#sync-status');
  syncStatus.textContent=q.selected==null?'Choose an answer.':'Answer saved on the server.';
  const show=choice=>Array.from(options.children).forEach((item,i)=>item.setAttribute('aria-pressed',String(i===choice)));
  q.options.forEach((option, index) => {
    const button = document.createElement('button');
    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = 'ABCD'[index];
    letter.setAttribute('aria-hidden','true');
    const text = document.createElement('span');
    text.className = 'option-text';
    text.textContent = option;
    button.append(letter,text);
    button.setAttribute('aria-label','Option '+'ABCD'[index]+': '+option);
    button.setAttribute('aria-pressed', String(q.selected === index));
    button.onclick = async () => {
      const buttons = Array.from(app.querySelectorAll('button'));
      const state = buttons.map(button => button.disabled);
      buttons.forEach(button => { button.disabled = true; });
      error.textContent = '';
      syncStatus.textContent='Saving answer to the server…';
      try {
        if (!permissionsActive || guard.paused) return;
        const payload={p_position:positionForRpc(position),p_selected:index};
        await saveOptimistically({show,next:index,save:async()=>{
          try{await call('answer',payload);}catch{await new Promise(resolve=>setTimeout(resolve,500));await call('answer',payload);}
        }});
        syncStatus.textContent='Answer saved on the server.';
      } catch { syncStatus.textContent='We could not confirm your answer. Check the connection and select it again.';fail(); }
      finally {
        buttons.forEach((button, i) => { button.disabled = state[i]; });
        const advanceButton = app.querySelector('#advance');
        if (advanceButton && options.isConnected) advanceButton.disabled = false;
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
  if (!permissionsActive || guard.paused) return;
  if (attempt.module === 'math1') {
    primeSound();
    const result = await call('submit');
    renderResult(result, true);
    return;
  }
  const module = await call('advance');
  attempt.module = module;
  attempt.module_started_at = (await call('resume')).module_started_at;
  board = undefined;
  await question(1);
}
const leaveExam=document.createElement('button');leaveExam.id='leave-exam';leaveExam.textContent='Leave exam';leaveExam.hidden=true;document.body.append(leaveExam);
leaveExam.onclick=async()=>{
 if(!confirm('Leave this exam? Your attempt will be abandoned and recorded as FAIL.'))return;
 if(!confirm('Confirm again: abandon the exam now?'))return;
 leaveExam.disabled=true;
 try{await abortAttempt('confirmed_quit');await native.clear();}
 catch{error.textContent='Could not record your exit. Restore the connection and try again.';}
 finally{leaveExam.disabled=false;}
};
let savedResult;
try { savedResult = JSON.parse(sessionStorage.getItem(savedResultKey)); } catch {}
if (savedResult?.token && savedResult.result?.result) {
  attempt = {token:savedResult.token};
  renderResult(savedResult.result);
} else {
  native.recover().then(result=>{login();if(result?.status==='abandoned')error.textContent='The previous session ended unexpectedly and was recorded as ABANDONED / FAIL. Ask your proctor for help.';}).catch(()=>{page('Interrupted exam','<p>An unfinished Windows session must be recorded before starting again. Restore your internet connection and restart the app.</p>');});
}
