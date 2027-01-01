import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { codePattern, remaining, positionForRpc, saveOptimistically } from '../student/flow.js';
import { borderline, online } from '../admin/rules.js';
import { canStart, missingDevices, acquireDevice } from '../student/devices.js';

test('codes and positions match the student form and staging index', async () => {
  assert(codePattern.test('ABJNPZ29'));
  assert(codePattern.test('39868561'));
  assert(codePattern.test('00010010'));
  const claimMigration=await readFile(new URL('../staging/numeric-claim-pattern.sql',import.meta.url),'utf8');
  assert.match(claimMigration,/\^\(\[0-9\]\{8\}\|\[A-HJ-NP-Z2-9\]\{8\}\)\$/);
  for (const code of ['ABJNPZ20','ABINPZ29','ABJNOZ29','ABJNPZ2','ABJNPZ222','1234567A']) assert(!codePattern.test(code));
  assert.equal(positionForRpc(1),0);
  assert.equal(positionForRpc(40),39);
  assert.throws(() => positionForRpc(41));
});
test('minimum durations retain server module timing', () => {
  const start = new Date(0).toISOString();
  for (const [module,minutes] of Object.entries({eng1:32,eng2:32,break:10,math1:35})) {
    assert.equal(remaining(module,start,minutes*60000-1),1);
    assert.equal(remaining(module,start,minutes*60000),0);
  }
});
test('override requires borderline in exactly one part and submitted status', () => {
  const result = {status:'submitted',result:'BORDERLINE',warnings:0,reading_pct:59,writing_pct:60,math_pct:60};
  assert(borderline(result));
  assert(borderline({...result,reading_pct:60,math_pct:58}));
  for (const update of [{math_pct:59},{reading_pct:60},{reading_pct:55},{math_pct:null},{warnings:3},{status:'abandoned'},{result:'FAIL'}]) {
    assert(!borderline({...result,...update}));
  }
});
test('monitoring marks offline at fifteen seconds', () => {
  const a = { status:'in_progress',last_seen:new Date(0).toISOString() };
  assert(online(a,14999));
  assert(!online(a,15000));
  assert(!online({...a,status:'abandoned'},1));
});
test('student deployment assets contain no staff paths, grading keys or privileged key', async () => {
  const root = new URL('../student/',import.meta.url);
  for (const name of await readdir(root,{recursive:true})) {
    if (!/\.(?:js|mjs|css|html|json)$/.test(name)) continue;
    const source = await readFile(new URL(name,root),'utf8');
    assert.doesNotMatch(source,/service_role|sb_secret_|correct_index|jamals_override|\/auth\/v1|\.\.\/admin/i);
    const jwt = source.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
    if (jwt) assert.equal(JSON.parse(Buffer.from(jwt[0].split('.')[1],'base64url')).role,'anon');
  }
  const evidence=await readFile(new URL('../staging/functions/jamals-evidence/index.ts',import.meta.url),'utf8');
  assert.match(evidence,/jamals-exam-student-staging\(\?:-\[a-z0-9\]\+\)\*\(\?:-as1ls-projects\)\?/);
  const livekit=await readFile(new URL('../staging/functions/livekit-token/index.ts',import.meta.url),'utf8');
  assert.match(livekit,/jamals-exam-student-staging\(\?:-\[a-z0-9\]\+\)\*\(\?:-as1ls-projects\)\?/);
  assert.match(livekit,/jamals-admin-staging\(\?:-\[a-z0-9\]\+\)\*\(\?:-as1ls-projects\)\?/);
});

test('camera, mic, and screen must all be active before start', () => {
  assert.equal(missingDevices({}),7);
  for (let missing=1; missing<=7; missing++) assert.equal(canStart(missing),false);
  const liveTrack = {readyState:'live',muted:false,enabled:true};
  const live = { getTracks: () => [liveTrack], getVideoTracks: () => [liveTrack] };
  const interrupted = { getTracks: () => [{readyState:'ended',muted:false,enabled:true}] };
  assert.equal(canStart(missingDevices({Camera:live,Mic:live,Screen:live})),true);
  assert.equal(canStart(missingDevices({Camera:live,Mic:interrupted,Screen:live})),false);
  const silentMic = { getTracks: () => [{...liveTrack,muted:true,enabled:false}] };
  assert.equal(missingDevices({Camera:live,Mic:silentMic,Screen:live}),0);
  assert.equal(canStart(3,1),false);
  const devices = {Camera:live,Mic:live};
  const screen = track => ({getVideoTracks: () => [track]});
  assert.equal(missingDevices({...devices,Screen:screen({...liveTrack,muted:true})}),0);
  assert.equal(missingDevices({...devices,Screen:screen({...liveTrack,enabled:false})}),4);
  assert.equal(missingDevices({...devices,Screen:screen({...liveTrack,readyState:'ended'})}),4);
});
test('screen check rejects whole-monitor capture and stops the track', async () => {
  let stopped=false;
  const track = { getSettings: () => ({displaySurface:'monitor'}), stop: () => { stopped=true; } };
  const media = { getDisplayMedia: async () => ({getVideoTracks:()=>[track],getTracks:()=>[track]}) };
  await assert.rejects(acquireDevice('Screen',media));
  assert(stopped);
});
test('staff login survives reload with rotated refresh tokens', async () => {
  const source=await readFile(new URL('../admin/app.js',import.meta.url),'utf8');
  assert.match(source,/sessionStorage\.setItem\(SESSION_KEY/);
  assert.match(source,/grant_type=refresh_token/);
  assert.match(source,/async function restoreSession/);
  assert.match(source,/await ensureFreshSession\(\)/);
});
test('student login requires claim for every code', async () => {
  const source=await readFile(new URL('../student/app.js',import.meta.url),'utf8');
  assert.match(source,/await rpc\('claim', \{ p_code \}\)/);
  assert.match(source,/if \(!session\.ok \|\| !session\.foundation\) throw/);
  assert.doesNotMatch(source,/mock|fake|placeholder|demo/i);
});

test('attempt lookup searches names and code suffixes without revealing codes', async () => {
  const {matchesAttempt,csvCell,sectionScore} = await import('../admin/attempts.js');
  const row = {student_name:'Example Student',code_label:'PN29A',status:'abandoned',result:'FAIL'};
  assert(matchesAttempt(row,'ABJPN29A','ABANDONED'));
  assert(matchesAttempt(row,'student',''));
  assert(!matchesAttempt(row,'student','PASS'));
  assert(matchesAttempt({...row,banned:true},'example','BANNED'));
  assert.equal(csvCell('=1+2'),'"\'=1+2"');
  assert.equal(sectionScore(60,30),'60% (18/30)');
});

test('student device requests can be submitted, reviewed, and reflected live',async()=>{
  const student=await readFile(new URL('../student/app.js',import.meta.url),'utf8');
  const admin=await readFile(new URL('../admin/app.js',import.meta.url),'utf8');
  const migration=await readFile(new URL('../staging/device-exception-requests.sql',import.meta.url),'utf8');
  assert.match(student,/Request an exception/);
  assert.match(student,/p_action:'request'/);
  assert.match(student,/p_action:'status'/);
  assert.match(student,/setInterval\(check,7000\)/);
  assert.match(admin,/Student requests/);
  assert.match(admin,/Approve request/);
  assert.match(admin,/startRequestNotifications/);
  assert.match(migration,/DEVICE_EXCEPTION_REQUEST_APPROVED/);
  assert.match(migration,/status='pending'/);
});

test('device exceptions are explicitly Admin-approved and tracked through claim',async()=>{
  const student=await readFile(new URL('../student/app.js',import.meta.url),'utf8');
  const admin=await readFile(new URL('../admin/management.js',import.meta.url),'utf8');
  const migration=await readFile(new URL('../staging/device-exemptions.sql',import.meta.url),'utf8');
  assert.match(student,/EXEMPTED BY ADMIN/);
  assert.match(student,/if\(!attempt\.camera_exempt\)guard\.start\(\)/);
  assert.match(admin,/Save device exception/);
  assert.match(admin,/Allow exam without a camera/);
  assert.match(admin,/Allow exam without a microphone/);
  assert.match(migration,/Admin required/);
  assert.match(migration,/camera_exempt/);
  assert.match(migration,/mic_exempt/);
});

test('student streams adaptively and retains only periodic attendance selfies',async () => {
  const source=await readFile(new URL('../student/app.js',import.meta.url),'utf8');
  const live=await readFile(new URL('../student/live.js',import.meta.url),'utf8');
  const admin=await readFile(new URL('../admin/app.js',import.meta.url),'utf8');
  assert.match(source,/edge\('livekit-token'\)/);
  assert.match(source,/edge\('jamals-evidence'/);
  assert.match(source,/await call\('advance'\)/);
  assert.match(source,/await call\('submit'\)/);
  assert.match(source,/setInterval\(\(\) => snapshot\('selfie',camera\), SNAPSHOT_INTERVAL_MS\)/);
  assert.doesNotMatch(source,/snapshot\('screen'/);
  assert.match(source,/await uploadFrame\('selfie',camera\)/);
  assert.match(live,/simulcast: true/);
  assert.match(live,/videoSimulcastLayers/);
  assert.match(live,/from '\.\/monitoring\.js'/);
  assert.match(admin,/frame\.dataset\.layout='camera'/);
  assert.match(admin,/\['screen','Screen'\]/);
  assert.match(admin,/Switch to screen/);
  assert.match(admin,/camera-focus/);
  assert.match(admin,/Attendance selfie/);
  assert.doesNotMatch(admin,/Last screen snapshot/);
  assert.match(source,/version\.json/);
  assert.match(source,/setInterval\(checkForUpdates,60000\)/);
  assert.match(source,/button\.disabled = false/);
  const migration=await readFile(new URL('../staging/early-module-finish.sql',import.meta.url),'utf8');
  assert.match(migration,/answer all questions before continuing/);
  assert.match(migration,/answer all questions before submitting/);
});

test('an answer shows at once, stays after a save and is cleared when the save is not confirmed', async () => {
  const shown = [];
  const show = choice => shown.push(choice);
  let finish;
  const saving = saveOptimistically({ show, next: 2, save: () => new Promise(resolve => { finish = resolve; }) });
  assert.deepEqual(shown, [2]);
  finish();
  await saving;
  assert.deepEqual(shown, [2]);
  await assert.rejects(saveOptimistically({ show, next: 0, save: () => Promise.reject(new Error('offline')) }));
  assert.deepEqual(shown, [2, 0, null]);
});
