import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const sql = await read('../staging/test-fixture-groups-safety.sql');
const rollback = await read('../staging/test-fixture-groups-safety-rollback.sql');
const original = await read('../staging/test-fixture-groups.sql');
const wrapper = sql.slice(sql.indexOf('create or replace function public.jamals_test_fixture_groups'));
const firstDelete = wrapper.search(/\bdelete from public\./);

test('staff_groups is matched by group_name, never by a missing group_id column', () => {
  assert.match(sql, /delete from public\.jamals_staff_groups t using public\.jamals_groups g where t\.group_name=g\.name and g\.staging_fixture/);
  assert.doesNotMatch(wrapper, /jamals_staff_groups[^;]*group_id/);
});

test('preview returns the inventory and deletes nothing', () => {
  const branch = wrapper.slice(wrapper.indexOf("if p_action='preview'"), wrapper.indexOf("if p_action<>'delete'"));
  assert.match(branch, /return public\.jamals_test_fixture_inventory\(\);/);
  assert.doesNotMatch(branch, /\b(delete|update|insert)\b/i);
  const helper = sql.slice(sql.indexOf('create or replace function public.jamals_test_fixture_inventory'), sql.indexOf('create or replace function public.jamals_test_fixture_groups'));
  assert.match(helper, /\bstable\b/);
  assert.doesNotMatch(helper, /\b(delete from|update public|insert into)\b/i);
  for (const key of ['groups','students','exams','questions','banks','codes','attempts','schedules'])
    assert.match(helper, new RegExp(`'${key}',`));
});

test('preview reports the blockers found on staging', () => {
  for (const key of ['in_progress_attempts','untagged_students','untagged_leaderboard_batches',
    'exam_is_catalog_bank','exam_used_as_bank_elsewhere','ordinary_schedules_reference_exam',
    'ordinary_groups_reference_exam','outside_leaderboard_members_reference_data'])
    assert.match(sql, new RegExp(`'${key}'`));
  assert.match(sql, /not r\.staging_test and r\.group_name in/);
  assert.match(sql, /not b\.staging_test and b\.group_name in/);
});

test('delete locks attempts, then checks blockers, before any row is touched', () => {
  const lock = wrapper.indexOf('lock table public.jamals_attempts in share row exclusive mode');
  const check = wrapper.indexOf("if not (inv->>'can_delete')::boolean then");
  assert.ok(lock > 0 && check > lock && firstDelete > check);
  assert.match(wrapper.slice(check, firstDelete), /raise exception 'Tagged test group delete blocked/);
  assert.match(wrapper, /set_config\('lock_timeout','5s',true\)/);
});

test('untagged people and batches are never deleted', () => {
  assert.match(wrapper, /delete from public\.jamals_rosters where staging_test and group_name in/);
  assert.match(wrapper, /delete from public\.jamals_leaderboard_batches where staging_test and group_name in/);
  assert.equal((wrapper.match(/delete from public\.jamals_rosters/g) || []).length, 1);
});

test('only Admin, helper not client-callable, audit kept', () => {
  assert.ok(wrapper.indexOf("is distinct from 'Admin'") < wrapper.indexOf("if p_action='list'"));
  assert.match(sql, /revoke all on function public\.jamals_test_fixture_inventory\(\) from public,anon,authenticated;/);
  assert.doesNotMatch(sql, /grant execute on function public\.jamals_test_fixture_inventory/);
  assert.match(wrapper, /'STAGING_TEST_GROUPS_DELETED'/);
});

test('rollback restores the original function and drops the helper', () => {
  assert.match(rollback, /drop function if exists public\.jamals_test_fixture_inventory\(\);/);
  const body = s => s.slice(s.indexOf('create or replace function'), s.indexOf('commit;'));
  assert.equal(body(rollback), body(original));
});
