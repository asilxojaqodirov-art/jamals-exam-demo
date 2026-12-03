import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { codePattern, modules, remaining, positionForRpc, demoQuestions } from '../student/flow.js';
import { borderline, online, placeholders } from '../admin/rules.js';

test('codes and positions match the student form and staging index', () => {
  assert(codePattern.test('ABJNPZ29'));
  for (const code of ['ABJNPZ20','ABINPZ29','ABJNOZ29','ABJNPZ2','ABJNPZ222']) assert(!codePattern.test(code));
  assert.equal(positionForRpc(1),0);
  assert.equal(positionForRpc(40),39);
  assert.throws(() => positionForRpc(41));
});
test('demo has one question per timed module and no answer keys', () => {
  assert.deepEqual(Object.keys(demoQuestions),modules.filter(module=>module !== 'break'));
  for (const q of Object.values(demoQuestions)) {
    assert.deepEqual(Object.keys(q).sort(),['options','prompt']);
    assert.equal(q.options.length,4);
  }
});
test('minimum durations retain server module timing', () => {
  const start = new Date(0).toISOString();
  for (const [module,minutes] of Object.entries({eng1:32,eng2:32,break:10,math1:35,math2:35})) {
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
test('bank contains exactly forty clearly labeled placeholders', () => {
  assert.deepEqual(placeholders,Array.from({length:40},(_,i)=>'Placeholder Q'+(i+1)));
});
test('student deployment assets contain no staff paths, grading keys or privileged key', async () => {
  const root = new URL('../student/',import.meta.url);
  for (const name of await readdir(root)) {
    const source = await readFile(new URL(name,root),'utf8');
    assert.doesNotMatch(source,/service_role|sb_secret_|correct_index|jamals_override|\/auth\/v1|\.\.\/admin/i);
    const jwt = source.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
    if (jwt) assert.equal(JSON.parse(Buffer.from(jwt[0].split('.')[1],'base64url')).role,'anon');
  }
});
