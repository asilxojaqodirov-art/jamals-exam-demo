-- Staging-only. Fixes P0002 "query returned no rows" on Assign when the group's
-- schedule points at an execution that was disabled or archived (e.g. via
-- Settings -> Archive exam). Instead of a strict lookup that crashes, a fresh
-- on-demand execution is created for the same bank + group, the schedule is
-- re-pointed to it (date/time kept), and codes are issued. Codes stay 8-digit
-- numeric via jamals_issue_named_codes; letter codes still claim (claim pattern
-- unchanged). Legacy bank / execution IDs resolve exactly as before.
begin;
create or replace function public.jamals_issue_attendance(
 p_exam uuid,p_students uuid[],p_group uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 g public.jamals_groups%rowtype; bank public.jamals_exams%rowtype;
 e public.jamals_exams%rowtype; v_bank_id uuid; run_id uuid; old_run uuid;
 names text[]; issued jsonb; batch uuid;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 select * into g from public.jamals_groups where id=p_group for update;
 if not found then raise exception 'Unknown group'; end if;

 -- Accept a catalog bank or a legacy standalone exam containing a full bank.
 select b.* into bank from public.jamals_exams b
 where b.id=p_exam and (
   exists(select 1 from public.jamals_exam_catalog c where c.exam_id=b.id and c.removed_at is null)
   or (select count(*) from public.jamals_questions q where q.exam_id=b.id and q.retired_at is null)>=90
 );
 -- Also normalize an execution ID to its catalog question_bank_id.
 if not found then
   select b.* into bank from public.jamals_exams requested
   join public.jamals_exams b on b.id=requested.question_bank_id
   where requested.id=p_exam and exists(
     select 1 from public.jamals_exam_catalog c where c.exam_id=b.id and c.removed_at is null);
 end if;
 if not found then raise exception 'Unknown exam bank'; end if;
 v_bank_id:=bank.id;

 select s.exam_id into run_id from public.jamals_exam_schedules s
  where s.bank_id=v_bank_id and s.group_id=p_group for update;
 if run_id is null then
   select candidate.id into run_id from public.jamals_exams candidate
    where candidate.question_bank_id=v_bank_id and candidate.group_name=g.name
      and candidate.level='Foundation' and candidate.enabled and candidate.archived_at is null
      and not exists(select 1 from public.jamals_exam_schedules sx where sx.exam_id=candidate.id)
    order by candidate.id limit 1 for update;
   if run_id is null then
     insert into public.jamals_exams(title,level,exam_date,group_name,teacher,enabled,question_bank_id)
     values(bank.title,'Foundation',(now() at time zone 'Asia/Tashkent')::date,g.name,
       coalesce((select display_name from public.jamals_staff where user_id=g.teacher_id),'Unassigned'),
       true,v_bank_id) returning id into run_id;
   end if;
   insert into public.jamals_exam_schedules(bank_id,group_id,exam_id,scheduled_date,scheduled_time,updated_by)
    values(v_bank_id,p_group,run_id,null,null,auth.uid());
 end if;

 select * into e from public.jamals_exams where id=run_id and enabled and archived_at is null for update;
 if not found then
   -- The scheduled execution was disabled or archived: create a fresh one on demand.
   old_run:=run_id;
   insert into public.jamals_exams(title,level,exam_date,group_name,teacher,enabled,question_bank_id)
   values(bank.title,'Foundation',(now() at time zone 'Asia/Tashkent')::date,g.name,
     coalesce((select display_name from public.jamals_staff where user_id=g.teacher_id),'Unassigned'),
     true,v_bank_id) returning * into e;
   run_id:=e.id;
   update public.jamals_exam_schedules set exam_id=run_id,updated_by=auth.uid()
    where bank_id=v_bank_id and group_id=p_group;
   insert into public.jamals_audit(actor,action,reason,new_scores)
   values(auth.uid(),'EXECUTION_REPLACED','Scheduled execution was disabled or archived; created a new one on demand',
     jsonb_build_object('group_id',p_group,'bank_id',v_bank_id,'old_exam_id',old_run,'exam_id',run_id));
 end if;

 if exists(select 1 from unnest(array['Reading','Writing','Math']) section_name
    where (select count(*) from public.jamals_questions q where q.exam_id=v_bank_id
     and q.retired_at is null and q.section=section_name)<30)
 then raise exception 'Bank needs 30 questions in each section'; end if;
 select array_agg(r.student_name order by r.student_name) into names
 from public.jamals_rosters r where r.id=any(p_students) and r.group_name=g.name
  and r.level=e.level and not r.banned;
 if coalesce(cardinality(names),0) not between 1 and 100 or cardinality(names)<>cardinality(p_students)
 then raise exception 'Select between 1 and 100 present students from this group'; end if;
 issued:=public.jamals_issue_named_codes(run_id,names);
 insert into public.jamals_leaderboard_batches(group_name) values(e.group_name) returning id into batch;
 insert into public.jamals_leaderboard_members(code_hash,batch_id,student_name)
 select extensions.digest(item->>'code','sha256'),batch,item->>'student_name'
 from jsonb_array_elements(issued) j(item);
 return issued;
end $$;
revoke all on function public.jamals_issue_attendance(uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.jamals_issue_attendance(uuid,uuid[],uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
