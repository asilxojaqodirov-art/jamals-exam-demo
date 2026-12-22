-- Staging-only rollback for staging/test-fixture-groups-safety.sql.
-- Restores jamals_test_fixture_groups(text) exactly as in
-- staging/test-fixture-groups.sql (the version live on staging on 2026-12-22,
-- including its staff_groups.group_id bug, which makes 'delete' fail and roll
-- back) and drops the inventory helper. 'preview' stops existing.
begin;
drop function if exists public.jamals_test_fixture_inventory();

-- Dedicated Admin-only inventory and removal RPC for groups explicitly tagged by
-- tagged-test-fixtures.sql. It never infers fixture status from a name prefix.
create or replace function public.jamals_test_fixture_groups(p_action text default 'list')
returns jsonb language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_action='list' then
   return (select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'kind','Test group') order by g.name),'[]'::jsonb)
     from public.jamals_groups g where g.staging_fixture);
 end if;
 if p_action<>'delete' then raise exception 'Unknown action'; end if;
 -- Check before touching any rows, so active test sessions are never interrupted.
 if exists(select 1 from public.jamals_attempts a join public.jamals_exams e on e.id=a.exam_id
   where a.status='in_progress' and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name))
 then raise exception 'A tagged test group has an active exam; finish or abandon it first'; end if;
 -- Remove fixture-associated activity only where the exam's exact group label
 -- matches a currently tagged fixture. Ordinary group data is not selected.
 delete from public.jamals_leaderboard_members lm using public.jamals_leaderboard_batches b
  where lm.batch_id=b.id and b.staging_test and b.group_name in
    (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_leaderboard_batches where staging_test and group_name in
    (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_device_exception_requests r using public.jamals_attempts a,public.jamals_exams e
  where r.attempt_id=a.id and a.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_attempt_questions q using public.jamals_attempts a,public.jamals_exams e
  where q.attempt_id=a.id and a.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_attempt_accommodations x using public.jamals_attempts a,public.jamals_exams e
  where x.attempt_id=a.id and a.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_evidence v using public.jamals_attempts a,public.jamals_exams e
  where v.attempt_id=a.id and a.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_codes c using public.jamals_exams e
  where c.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_attempts a using public.jamals_exams e
  where a.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_questions q using public.jamals_exams e
  where q.exam_id=e.id and exists(select 1 from public.jamals_groups g where g.staging_fixture and g.name=e.group_name);
 delete from public.jamals_exam_schedules s using public.jamals_groups g where s.group_id=g.id and g.staging_fixture;
 delete from public.jamals_teacher_groups t using public.jamals_groups g where t.group_id=g.id and g.staging_fixture;
 delete from public.jamals_staff_groups t using public.jamals_groups g where t.group_id=g.id and g.staging_fixture;
 -- Detach group pointers before deleting fixture execution rows.
 update public.jamals_groups g set midterm_id=null where g.staging_fixture and g.midterm_id is not null;
 update public.jamals_groups g set final_id=null where g.staging_fixture and g.final_id is not null;
 -- Remove fixture executions/catalog rows after their dependent attempt data.
 delete from public.jamals_custom_exam_banks b using public.jamals_exams e
  where b.exam_id=e.id and e.group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_exam_banks b using public.jamals_exams e
  where b.exam_id=e.id and e.group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_exams e where e.group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_rosters where staging_test and group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_groups where staging_fixture;
 get diagnostics affected=row_count;
 insert into public.jamals_audit(actor,action,reason,new_scores)
 values(auth.uid(),'STAGING_TEST_GROUPS_DELETED','Deleted tagged fixture groups',jsonb_build_object('groups',affected));
 return jsonb_build_object('deleted_groups',affected);
end $$;
revoke all on function public.jamals_test_fixture_groups(text) from public,anon,authenticated;
grant execute on function public.jamals_test_fixture_groups(text) to authenticated;
notify pgrst,'reload schema';
commit;
