import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const sql = await read('../staging/guard-staff-resume.sql');
const rollback = await read('../staging/guard-staff-resume-rollback.sql');
const check = await read('../tests/sql/guard-staff-resume.sql');
const guard = await read('../student/guard.js');
const admin = await read('../admin/app.js');
const body = sql.slice(sql.indexOf('create or replace function public.jamals_guard_staff_resume'), sql.indexOf('end $$;'));

test('only Admin or Proctor, with a 3-400 character reason, on a paused active attempt', () => {
  const roleCheck = body.indexOf("not in ('Admin','Proctor') then raise exception 'Proctor required'");
  const reasonCheck = body.indexOf("length(note) not between 3 and 400");
  const firstWrite = body.search(/\bupdate public\./);
  assert.ok(roleCheck > 0 && reasonCheck > roleCheck && firstWrite > reasonCheck);
  assert.match(body, /status='in_progress' for update;/);
  assert.match(body, /if a\.guard_paused_at is null then raise exception 'Attempt is not paused'/);
  assert.match(body, /security definer set search_path=''/);
});

test('ends the pause, gives lost minutes back, clears the proctor lock, never touches grading', () => {
  assert.match(body, /lost := greatest\(clock_timestamp\(\)-a\.guard_paused_at, interval '0'\);/);
  assert.match(body, /module_started_at=module_started_at\+lost/);
  assert.match(body, /guard_paused_at=null/);
  assert.match(body, /guard_proctor_required=false/);
  assert.doesNotMatch(body, /\b(warnings|guard_warnings|result|reading_pct|writing_pct|math_pct)\s*=/);
});

test('every staff resume is audited with who, why and what was returned', () => {
  assert.match(body, /insert into public\.jamals_audit\(actor,action,attempt_id,reason,new_scores\)\s*values\(auth\.uid\(\),'GUARD_STAFF_RESUME',a\.id,note,/);
  for (const key of ['paused_reason', 'paused_at', 'returned_seconds']) assert.match(body, new RegExp(`'${key}'`));
});

test('anon cannot call it; rollback only drops the function and keeps audit history', () => {
  assert.match(sql, /revoke all on function public\.jamals_guard_staff_resume\(uuid,text\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.jamals_guard_staff_resume\(uuid,text\) to authenticated;/);
  assert.match(rollback, /drop function if exists public\.jamals_guard_staff_resume\(uuid,text\);/);
  assert.doesNotMatch(rollback, /\b(delete|update|insert|truncate)\b/i);
});

test('the staging check runs in a transaction that is always rolled back', () => {
  assert.match(check, /^-- [\s\S]*?\nbegin;/);
  assert.match(check.trim(), /rollback;$/);
  assert.doesNotMatch(check, /\bcommit\b/i);
});

test('student pause screen closes by itself after staff allow, only after a server-confirmed pause', () => {
  assert.match(guard, /releasePoll\?\?=setInterval\(checkRelease,4000\)/);
  assert.match(guard, /const now=await report\('status'\);/);
  assert.match(guard, /if\(now\?\.paused\)\{serverPaused=true;/);
  assert.match(guard, /if\(serverPaused&&now&&!now\.paused\)\{/);
  assert.match(guard, /await resumed\(now\);/);
  assert.match(guard, /stop\(\)\{stopped=true;clearInterval\(timer\);clearInterval\(releasePoll\);/);
});

test('after a staff resume a broken face check warns but does not pause again', () => {
  assert.match(guard, /if\(staffResumed\)\{display\('FACE_CHECK_UNAVAILABLE'\);/);
  assert.match(guard, /else await event\('FACE_CHECK_UNAVAILABLE',true\);/);
  assert.match(guard, /if\(faces>=1\)\{healthyAt=now;staffResumed=false;/);
});

test('admin shows "Let student continue" with a required reason on every paused attempt', () => {
  assert.match(admin, /if\(attempt\.guard_paused_at&&\['Admin','Proctor'\]\.includes\(role\)\)\{/);
  assert.match(admin, /action\('Let student continue',badge,async\(\)=>\{const why=note\.value\.trim\(\);if\(why\.length<3\)\{note\.focus\(\);return;\}await staffRpc\('guard_staff_resume',\{p_attempt:attempt\.id,p_reason:why\}\);/);
});
