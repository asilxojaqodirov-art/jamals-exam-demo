begin;
-- Dates belong to an exam/group pair, never to a reusable question bank.
create table public.jamals_exam_schedules (
 bank_id uuid not null references public.jamals_exams(id),
 group_id uuid not null references public.jamals_groups(id),
 exam_id uuid not null unique references public.jamals_exams(id),
 scheduled_date date,
 scheduled_time time,
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id),
 primary key(bank_id,group_id),
 check(scheduled_date is not null or scheduled_time is null)
);
alter table public.jamals_exam_schedules enable row level security;
revoke all on public.jamals_exam_schedules from public,anon,authenticated;
-- A group may use any catalog exam, including custom banks.
alter table public.jamals_exams drop constraint jamals_exams_question_bank_id_fkey;
alter table public.jamals_exams add constraint jamals_exams_question_bank_id_fkey
 foreign key(question_bank_id) references public.jamals_exams(id);
-- Preserve all existing group dates and execution IDs; legacy time remains explicitly unset.
insert into public.jamals_exam_schedules(bank_id,group_id,exam_id,scheduled_date)
select coalesce(e.question_bank_id,e.id),g.id,e.id,e.exam_date
from public.jamals_groups g join public.jamals_exams e on e.id in (g.midterm_id,g.final_id);

create or replace function public.jamals_managed_exam(p_exam uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.jamals_groups where p_exam in (midterm_id,final_id))
 or exists(select 1 from public.jamals_exam_schedules where exam_id=p_exam)
$$;

create function public.jamals_schedules(p_action text default 'list',p_exam uuid default null,
 p_group uuid default null,p_date date default null,p_time time default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare access text:=public.jamals_role(); g public.jamals_groups%rowtype;
 b public.jamals_exams%rowtype; s public.jamals_exam_schedules%rowtype;
 previous jsonb; run_id uuid; sitting text; staff_name text;
begin
 if coalesce(access,'') not in ('Admin','Proctor','Teacher') then raise exception 'Staff required'; end if;
 if p_action='list' then
  return jsonb_build_object(
   'exams',(select coalesce(jsonb_agg(to_jsonb(x) order by x.title),'[]') from (
     select e.id,e.title from public.jamals_exams e where exists(
       select 1 from public.jamals_exam_catalog c where c.exam_id=e.id and c.removed_at is null)
       or exists(select 1 from public.jamals_exam_schedules srow where srow.bank_id=e.id)
    ) x),
   'groups',public.jamals_group_catalog()->'groups',
   'rows',(select coalesce(jsonb_agg(to_jsonb(x) order by x.title,x.group_name),'[]') from (
    select srow.bank_id,srow.group_id,srow.exam_id,brow.title,grow.name as group_name,srow.scheduled_date,srow.scheduled_time,
      case when exists(select 1 from public.jamals_attempts a where a.exam_id=srow.exam_id)
        and not exists(select 1 from public.jamals_attempts a where a.exam_id=srow.exam_id and a.status='in_progress')
        and not exists(select 1 from public.jamals_codes c where c.exam_id=srow.exam_id and c.burned_at is null)
      then 'Finished' when srow.scheduled_date is null then 'Unscheduled' else 'Scheduled' end as status
    from public.jamals_exam_schedules srow join public.jamals_groups grow on grow.id=srow.group_id
     join public.jamals_exams brow on brow.id=srow.bank_id
    where access<>'Teacher' or grow.teacher_id=auth.uid()
       or exists(select 1 from public.jamals_teacher_groups t where t.group_id=grow.id and t.teacher_id=auth.uid())
   ) x));
 end if;
 if access<>'Admin' then raise exception 'Admin required'; end if;
 if p_action not in ('save','delete') then raise exception 'Unknown action'; end if;
 select * into strict g from public.jamals_groups where id=p_group for update;
 select * into s from public.jamals_exam_schedules where bank_id=p_exam and group_id=p_group for update;
 previous:=to_jsonb(s);
 select * into strict b from public.jamals_exams where id=p_exam;
 if s.exam_id is null and not exists(select 1 from public.jamals_exam_catalog where exam_id=p_exam and removed_at is null)
 then raise exception 'Unknown exam'; end if;
 if s.exam_id is not null then
   perform 1 from public.jamals_exams where id=s.exam_id for update;
   if exists(select 1 from public.jamals_attempts where exam_id=s.exam_id)
     then raise exception 'Started exams cannot be rescheduled or deleted'; end if;
   if exists(select 1 from public.jamals_codes where exam_id=s.exam_id)
     then raise exception 'Codes already issued; schedule is locked'; end if;
 end if;
 if p_action='delete' then
   if s.exam_id is null then raise exception 'Unknown schedule'; end if;
   update public.jamals_exam_schedules set scheduled_date=null,scheduled_time=null,updated_at=now(),updated_by=auth.uid()
    where bank_id=p_exam and group_id=p_group;
   update public.jamals_exams set enabled=false where id=s.exam_id;
 else
   if p_date is null or p_time is null or p_date<(now() at time zone 'Asia/Tashkent')::date
     then raise exception 'Choose today or a future date and time'; end if;
   run_id:=s.exam_id;
   if run_id is null then
     select display_name into staff_name from public.jamals_staff where user_id=g.teacher_id;
     insert into public.jamals_exams(title,level,exam_date,group_name,teacher,enabled,question_bank_id)
      values(b.title,'Foundation',p_date,g.name,coalesce(staff_name,'Unassigned'),true,p_exam) returning id into run_id;
     insert into public.jamals_exam_schedules(bank_id,group_id,exam_id,scheduled_date,scheduled_time,updated_by)
      values(p_exam,p_group,run_id,p_date,p_time,auth.uid());
     select c.sitting into sitting from public.jamals_exam_catalog c where c.exam_id=p_exam;
     if sitting='Midterm' and g.midterm_id is null then update public.jamals_groups set midterm_id=run_id where id=g.id;
     elsif sitting='Final' and g.final_id is null then update public.jamals_groups set final_id=run_id where id=g.id; end if;
   else
     update public.jamals_exam_schedules set scheduled_date=p_date,scheduled_time=p_time,updated_at=now(),updated_by=auth.uid()
      where bank_id=p_exam and group_id=p_group;
     update public.jamals_exams set exam_date=p_date,enabled=true,archived_at=null where id=run_id;
   end if;
 end if;
 insert into public.jamals_audit(actor,action,reason,old_scores,new_scores)
 values(auth.uid(),'schedule:'||p_action,b.title||' · '||g.name,previous,
  jsonb_build_object('bank_id',p_exam,'group_id',p_group,'exam_id',coalesce(run_id,s.exam_id),
    'date',case when p_action='save' then p_date end,'time',case when p_action='save' then p_time end));
 return to_jsonb(coalesce(run_id,s.exam_id));
end $$;
revoke all on function public.jamals_schedules(text,uuid,uuid,date,time) from public,anon,authenticated;
grant execute on function public.jamals_schedules(text,uuid,uuid,date,time) to authenticated;

-- Extend the existing role-scoped catalog with additional schedule execution IDs.
do $$
declare d text; revised text;
begin
 d:=pg_get_functiondef('public.jamals_group_catalog()'::regprocedure);
 revised:=replace(d,'to_jsonb(g) order by g.name',
  $r$to_jsonb(g)||jsonb_build_object('scheduled_exam_ids',(select coalesce(jsonb_agg(s.exam_id),'[]') from public.jamals_exam_schedules s where s.group_id=g.id)) order by g.name$r$);
 if d=revised then raise exception 'Unexpected group catalog'; end if;
 execute revised;
 d:=pg_get_functiondef('public.jamals_attendance_state(uuid)'::regprocedure);
 revised:=replace(d,'p_exam in (g.midterm_id,g.final_id)',
  '(p_exam in (g.midterm_id,g.final_id) or exists(select 1 from public.jamals_exam_schedules s where s.group_id=g.id and s.exam_id=p_exam))');
 if d=revised then raise exception 'Unexpected attendance access'; end if;
 execute revised;
 d:=pg_get_functiondef('public.jamals_observer_identity(uuid)'::regprocedure);
 revised:=replace(d,'a.exam_id in (g.midterm_id,g.final_id)',
  '(a.exam_id in (g.midterm_id,g.final_id) or exists(select 1 from public.jamals_exam_schedules s where s.group_id=g.id and s.exam_id=a.exam_id))');
 if d=revised then raise exception 'Unexpected observer access'; end if;
 execute revised;
 -- Catalog metadata updates now change ONLY the title. Legacy date action explicitly fails.
 d:=pg_get_functiondef('public.jamals_exam_manager(text,uuid,jsonb)'::regprocedure);
 revised:=replace(d,$r$if p_action='list' then$r$,$r$if p_action='date' or p_input ? 'date' then raise exception 'Set dates in Schedules'; end if;
 if p_action='list' then$r$);
 revised:=replace(revised,$r$exam_date=coalesce(new_date,exam_date),catalog_scheduled=new_date is not null$r$,
  'exam_date=exam_date,catalog_scheduled=catalog_scheduled');
 if revised=d then raise exception 'Unexpected exam metadata'; end if;
 execute revised;
 -- The old schedule API has no time; reject it so all assignments use Schedules.
end $$;
create or replace function public.jamals_schedule_bank(p_group uuid,p_sitting text,p_date date)
returns uuid language plpgsql security definer set search_path='' as $$
begin raise exception 'Set dates in Schedules'; end $$;
-- Block the older manage_group date action as well, without changing group enrollment or teachers.
do $$ declare d text; begin
 d:=pg_get_functiondef('public.jamals_manage_group(text,uuid,text,uuid,date)'::regprocedure);
 d:=replace(d,$r$elsif p_action='midterm' then$r$,$r$elsif p_action='midterm' then
 raise exception 'Set dates in Schedules';$r$);
 execute d;
end $$;
notify pgrst,'reload schema';
commit;
