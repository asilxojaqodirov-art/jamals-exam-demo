-- Staging-only. NOT yet applied. Replaces public.jamals_test_fixture_groups(text).
-- Why:
--  1. The live delete referenced jamals_staff_groups.group_id, which does not
--     exist (the table has user_id, group_name). Any delete raised an error and
--     rolled back. Fixed to match by group_name.
--  2. New p_action='preview': exact counts + blockers, deletes nothing.
--  3. Delete is refused while any blocker exists. Untagged people/batches that
--     sit inside a tagged group are never auto-deleted: they block instead.
--  4. Delete locks jamals_attempts (SHARE ROW EXCLUSIVE) before checking
--     blockers, so jamals_claim cannot insert a new attempt between the check
--     and the deletes. Lock wait is capped at 5s.
-- Rollback: staging/test-fixture-groups-safety-rollback.sql
begin;

-- Internal helper: inventory of everything a delete would touch, plus blockers.
-- Not callable by clients; only the SECURITY DEFINER wrapper below uses it.
create or replace function public.jamals_test_fixture_inventory()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare counts jsonb; blockers jsonb;
begin
 with fg as (select id,name from public.jamals_groups where staging_fixture),
 fe as (select e.id from public.jamals_exams e where e.group_name in (select name from fg)),
 fa as (select a.id,a.status from public.jamals_attempts a where a.exam_id in (select id from fe)),
 lb as (select b.id from public.jamals_leaderboard_batches b where b.staging_test and b.group_name in (select name from fg))
 select jsonb_build_object(
   'groups',(select count(*) from fg),
   'students',(select count(*) from public.jamals_rosters r where r.staging_test and r.group_name in (select name from fg)),
   'exams',(select count(*) from fe),
   'questions',(select count(*) from public.jamals_questions q where q.exam_id in (select id from fe)),
   'banks',(select count(*) from public.jamals_exam_banks b where b.exam_id in (select id from fe))
          +(select count(*) from public.jamals_custom_exam_banks b where b.exam_id in (select id from fe)),
   'codes',(select count(*) from public.jamals_codes c where c.exam_id in (select id from fe)),
   'attempts',(select count(*) from fa),
   'attempt_questions',(select count(*) from public.jamals_attempt_questions q where q.attempt_id in (select id from fa)),
   'evidence',(select count(*) from public.jamals_evidence v where v.attempt_id in (select id from fa)),
   'schedules',(select count(*) from public.jamals_exam_schedules s where s.group_id in (select id from fg)),
   'leaderboard_batches',(select count(*) from lb),
   'leaderboard_members',(select count(*) from public.jamals_leaderboard_members m where m.batch_id in (select id from lb)),
   'teacher_groups',(select count(*) from public.jamals_teacher_groups t where t.group_id in (select id from fg)),
   'staff_groups',(select count(*) from public.jamals_staff_groups t where t.group_name in (select name from fg))
 ),
 jsonb_build_object(
   'in_progress_attempts',(select count(*) from fa where status='in_progress'),
   'untagged_students',(select count(*) from public.jamals_rosters r where not r.staging_test and r.group_name in (select name from fg)),
   'untagged_leaderboard_batches',(select count(*) from public.jamals_leaderboard_batches b where not b.staging_test and b.group_name in (select name from fg)),
   'exam_is_catalog_bank',(select count(*) from public.jamals_exam_catalog c where c.exam_id in (select id from fe)),
   'exam_used_as_bank_elsewhere',(select count(*) from public.jamals_exams x where x.question_bank_id in (select id from fe) and x.id not in (select id from fe)),
   'ordinary_schedules_reference_exam',(select count(*) from public.jamals_exam_schedules s where (s.bank_id in (select id from fe) or s.exam_id in (select id from fe)) and s.group_id not in (select id from fg)),
   'ordinary_groups_reference_exam',(select count(*) from public.jamals_groups g where not g.staging_fixture and (g.midterm_id in (select id from fe) or g.final_id in (select id from fe))),
   'outside_leaderboard_members_reference_data',(select count(*) from public.jamals_leaderboard_members m
       where m.batch_id not in (select id from lb) and (
         m.attempt_id in (select id from fa)
         or m.code_hash in (select c.code_hash from public.jamals_codes c where c.exam_id in (select id from fe))))
 )
 into counts,blockers;
 -- Keep only blockers that are actually present.
 blockers:=coalesce((select jsonb_object_agg(key,value) from jsonb_each(blockers) where (value)::bigint>0),'{}'::jsonb);
 return jsonb_build_object('counts',counts,'blockers',blockers,'can_delete',blockers='{}'::jsonb);
end $$;
revoke all on function public.jamals_test_fixture_inventory() from public,anon,authenticated;

create or replace function public.jamals_test_fixture_groups(p_action text default 'list')
returns jsonb language plpgsql security definer set search_path='' as $$
declare affected integer; inv jsonb;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_action='list' then
   return (select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'kind','Test group') order by g.name),'[]'::jsonb)
     from public.jamals_groups g where g.staging_fixture);
 end if;
 if p_action='preview' then
   return public.jamals_test_fixture_inventory();
 end if;
 if p_action<>'delete' then raise exception 'Unknown action'; end if;

 -- Lock first: no new attempt can be inserted (jamals_claim) and no tagging
 -- can change until this transaction ends. Fail fast instead of queueing.
 perform set_config('lock_timeout','5s',true);
 lock table public.jamals_attempts in share row exclusive mode;
 lock table public.jamals_groups in share row exclusive mode;
 lock table public.jamals_rosters in share row exclusive mode;
 lock table public.jamals_leaderboard_batches in share row exclusive mode;

 -- Check every blocker before touching any rows.
 inv:=public.jamals_test_fixture_inventory();
 if not (inv->>'can_delete')::boolean then
   raise exception 'Tagged test group delete blocked: %',inv->'blockers'::text;
 end if;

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
 delete from public.jamals_staff_groups t using public.jamals_groups g where t.group_name=g.name and g.staging_fixture;
 update public.jamals_groups g set midterm_id=null where g.staging_fixture and g.midterm_id is not null;
 update public.jamals_groups g set final_id=null where g.staging_fixture and g.final_id is not null;
 delete from public.jamals_custom_exam_banks b using public.jamals_exams e
  where b.exam_id=e.id and e.group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_exam_banks b using public.jamals_exams e
  where b.exam_id=e.id and e.group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_exams e where e.group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_rosters where staging_test and group_name in (select name from public.jamals_groups where staging_fixture);
 delete from public.jamals_groups where staging_fixture;
 get diagnostics affected=row_count;
 insert into public.jamals_audit(actor,action,reason,new_scores)
 values(auth.uid(),'STAGING_TEST_GROUPS_DELETED','Deleted tagged fixture groups',
   jsonb_build_object('groups',affected,'counts',inv->'counts'));
 return jsonb_build_object('deleted_groups',affected,'counts',inv->'counts');
end $$;
revoke all on function public.jamals_test_fixture_groups(text) from public,anon,authenticated;
grant execute on function public.jamals_test_fixture_groups(text) to authenticated;
notify pgrst,'reload schema';
commit;
