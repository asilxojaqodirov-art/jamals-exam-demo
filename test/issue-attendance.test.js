import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const fix = await read('../staging/issue-attendance-archived-execution.sql');
const rollback = await read('../staging/issue-attendance-archived-execution-rollback.sql');
const previous = await read('../staging/optional-schedule-issuance.sql');
const fn = s => s.slice(s.indexOf('create or replace function public.jamals_issue_attendance'), s.indexOf('end $$;'));

test('archived or disabled scheduled execution no longer raises P0002', () => {
  const body = fn(fix);
  assert.doesNotMatch(body, /into strict/);
  assert.match(body, /select \* into e from public\.jamals_exams where id=run_id and enabled and archived_at is null for update;\s*if not found then/);
  assert.match(body, /update public\.jamals_exam_schedules set exam_id=run_id/);
  assert.match(body, /'EXECUTION_REPLACED'/);
  assert.match(body, /if not found then raise exception 'Unknown group'; end if;/);
});

test('normal path keeps Admin check, bank size rule, roster rule and code issuance', () => {
  const body = fn(fix);
  assert.ok(body.indexOf("is distinct from 'Admin'") < body.indexOf('from public.jamals_groups'));
  assert.match(body, /Bank needs 30 questions in each section/);
  assert.match(body, /Select between 1 and 100 present students from this group/);
  assert.match(body, /issued:=public\.jamals_issue_named_codes\(run_id,names\);/);
  assert.match(fix, /revoke all on function public\.jamals_issue_attendance\(uuid,uuid\[\],uuid\) from public,anon,authenticated;/);
});

test('rollback restores the previous function exactly', () => {
  assert.equal(fn(rollback), fn(previous));
  assert.match(rollback, /^begin;$/m);
  assert.match(rollback, /^commit;$/m);
});
