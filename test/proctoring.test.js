import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fullscreenPolicy, micState, MIC_SILENT_MS } from '../student/proctor.js';
import { logKind, logDetail, filterLogs, logTone } from '../admin/logs.js';

const read = path => readFile(new URL('../'+path,import.meta.url),'utf8');

test('fullscreen: exits 1-3 are logged, the 4th and later raise a warning', () => {
  for (const exits of [1,2,3]) assert.equal(fullscreenPolicy(exits).warn,false);
  assert.equal(fullscreenPolicy(4).warn,true);
  assert.equal(fullscreenPolicy(9).warn,true);
});

test('mic level: silence is flagged only after 30 continuous seconds and clears on sound', () => {
  let state = micState(0,null,1000);
  assert.equal(state.silent,false);
  state = micState(0,state.silentSince,1000+MIC_SILENT_MS-1);
  assert.equal(state.silent,false);
  state = micState(0.001,state.silentSince,1000+MIC_SILENT_MS);
  assert.equal(state.silent,true);
  assert.deepEqual(micState(0.3,state.silentSince,99999),{silentSince:null,silent:false});
});

test('network drop pauses and auto-resumes without aborting or counting a device drop', async () => {
  const app = await read('student/app.js');
  const proctor = await read('student/proctor.js');
  assert.match(app,/networkWatch\(\{/);
  assert.match(app,/onDrop:\(\)=>networkPause\(\)/);
  assert.match(app,/softLog\('NETWORK_DROP'/);
  assert.doesNotMatch(app,/addEventListener\('offline',\(\)=>pauseConnection\(\)\)/);
  const pause = app.slice(app.indexOf('function networkPause'),app.indexOf('async function networkResume'));
  assert.doesNotMatch(pause,/abort|deviceState\('drop'/);
  assert.match(proctor,/window\.addEventListener\('online', restore\)/);
  assert.match(proctor,/failures >= 2/);
});

test('copy, paste, right-click and tab switch are blocked/logged; fullscreen requested on Start', async () => {
  const guard = await read('student/guard.js');
  const app = await read('student/app.js');
  assert.match(guard,/'contextmenu','copy','cut','paste'/);
  assert.match(guard,/RIGHT_CLICK_BLOCKED/);
  assert.match(guard,/COPY_PASTE_BLOCKED/);
  assert.match(guard,/event\('TAB_SWITCH',true\)/);
  assert.match(app,/proctor\.requestFullscreen\(\);\n\s+if \(starting/);
  assert.doesNotMatch(app,/micMeter\('mic-indicator'\)/);
});

test('soft proctoring migration only logs: it never pauses, grades or abandons', async () => {
  const sql = await read('staging/proctoring-next-level.sql');
  assert.match(sql,/create or replace function public\.jamals_proctor_log/);
  assert.match(sql,/'PROCTOR_EVENT'/);
  assert.match(sql,/recent>=30/);
  assert.doesNotMatch(sql,/update public\.jamals_attempts|guard_paused_at|status='abandoned'|result=/);
  assert.doesNotMatch(sql,/jamals_guard\(/);
});

test('admin logs classify and filter events by student and type', () => {
  const entries = [
    {action:'GUARD_WARNING',reason:'TAB_SWITCH',attempt_id:'a',student_name:'Ali Karimov'},
    {action:'PROCTOR_EVENT',reason:'NETWORK_DROP',attempt_id:'b',student_name:'Zara N',new_scores:{seconds:12}},
    {action:'PROCTOR_EVENT',reason:'FULLSCREEN_EXIT',attempt_id:'b',student_name:'Zara N',new_scores:{count:4}},
    {action:'override:PASS',reason:'Reviewed',attempt_id:null},
  ];
  assert.equal(logKind(entries[0]),'TAB_SWITCH');
  assert.equal(logDetail(entries[1]),'Offline 12s');
  assert.equal(logDetail(entries[2]),'Exit #4');
  assert.equal(logTone('FULLSCREEN_WARNING'),'bad');
  assert.equal(filterLogs(entries,{student:'zara'}).length,2);
  assert.equal(filterLogs(entries,{kind:'TAB_SWITCH'}).length,1);
  assert.equal(filterLogs(entries,{kind:'STAFF'}).length,1);
});
