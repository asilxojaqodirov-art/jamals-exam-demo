begin;

alter table public.jamals_groups add column track text not null default 'Bootcamp'
  check (track in ('Bootcamp','Pre-SAT','Advanced'));
alter table public.jamals_rosters add column extra_minutes integer not null default 0 check(extra_minutes between 0 and 60);
alter table public.jamals_attempts add column extra_minutes integer not null default 0 check(extra_minutes between 0 and 60);
alter table public.jamals_exams add column archived_at timestamptz;

create table public.jamals_exam_banks (
  track text not null check (track in ('Bootcamp','Pre-SAT','Advanced')),
  sitting text not null check (sitting in ('Midterm','Final')),
  exam_id uuid not null unique references public.jamals_exams(id),
  primary key(track,sitting)
);
alter table public.jamals_exam_banks enable row level security;
revoke all on public.jamals_exam_banks from public,anon,authenticated;

do $$
declare track text; sitting text; bank uuid;
begin
 for track in select unnest(array['Bootcamp','Pre-SAT','Advanced']) loop
  for sitting in select unnest(array['Midterm','Final']) loop
   insert into public.jamals_exams(title,level,exam_date,group_name,teacher)
   values(track||' '||sitting,'Foundation',current_date,'Question bank','Unassigned') returning id into bank;
   insert into public.jamals_exam_banks values(track,sitting,bank);
   if track='Bootcamp' and sitting='Midterm' then
     insert into public.jamals_questions(exam_id,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link)
     select bank,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link
     from public.jamals_questions where exam_id='db033254-344c-4d74-9f67-8c981fa24c30';
   end if;
  end loop;
 end loop;
end $$;

create function public.jamals_bank(p_bank uuid default null,p_question jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare section text; module text; options jsonb; correct integer;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_bank is null then
   return (select jsonb_agg(to_jsonb(b)||jsonb_build_object('count',
      (select count(*) from public.jamals_questions q where q.exam_id=b.exam_id)) order by b.track,b.sitting)
      from public.jamals_exam_banks b);
 end if;
 perform 1 from public.jamals_exam_banks where exam_id=p_bank for update;
 if not found then raise exception 'Unknown bank'; end if;
 if p_question is not null then
   section:=p_question->>'section';
   module:=case section when 'Reading' then 'eng1' when 'Writing' then 'eng2' when 'Math' then 'math1' end;
   options:=p_question->'options';
   correct:=(p_question->>'correct')::integer;
   if module is null or coalesce(length(btrim(p_question->>'prompt')),0) not between 1 and 8000
      or jsonb_typeof(options) is distinct from 'array' or jsonb_array_length(options)<>4
      or exists(select 1 from jsonb_array_elements(options) o
                 where jsonb_typeof(o)<>'string' or length(btrim(o#>>'{}')) not between 1 and 2000)
      or correct is null or correct not between 0 and 3 then raise exception 'Invalid question'; end if;
   insert into public.jamals_questions(exam_id,module,section,prompt,passage,options,correct_index)
   values(p_bank,module,section,btrim(p_question->>'prompt'),nullif(btrim(p_question->>'passage'),''),options,correct);
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('section',q.section,'prompt',q.prompt,'options',q.options,
      'correct',q.correct_index) order by q.section,q.id),'[]'::jsonb) from public.jamals_questions q where q.exam_id=p_bank);
end $$;

create function public.jamals_schedule_bank(p_group uuid,p_sitting text,p_date date)
returns uuid language plpgsql security definer set search_path='' as $$
declare g public.jamals_groups%rowtype; bank uuid; new_exam uuid; assigned_teacher text;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 select * into strict g from public.jamals_groups where id=p_group for update;
 if p_sitting is null or p_sitting not in ('Midterm','Final') or p_date is null or p_date<(now() at time zone 'Asia/Tashkent')::date
   or (case p_sitting when 'Midterm' then g.midterm_id else g.final_id end) is not null then raise exception 'Invalid sitting or date'; end if;
 select exam_id into strict bank from public.jamals_exam_banks where track=g.track and sitting=p_sitting for update;
 if exists(select 1 from unnest(array['Reading','Writing','Math']) s(section)
    where (select count(*) from public.jamals_questions q where q.exam_id=bank and q.section=s.section)<30)
    then raise exception 'Bank needs 30 questions in each section'; end if;
 select display_name into assigned_teacher from public.jamals_staff where user_id=g.teacher_id;
 insert into public.jamals_exams(title,level,exam_date,group_name,teacher,enabled)
 values(g.track||' '||p_sitting,'Foundation',p_date,g.name,coalesce(assigned_teacher,'Unassigned'),true)
 returning id into new_exam;
 insert into public.jamals_questions(exam_id,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link)
 select new_exam,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link
 from (select q.*,row_number() over(partition by q.section order by q.id) as pos
       from public.jamals_questions q where q.exam_id=bank) q where pos<=30;
 if p_sitting='Midterm' then update public.jamals_groups set midterm_id=new_exam where id=g.id;
 else update public.jamals_groups set final_id=new_exam where id=g.id; end if;
 return new_exam;
end $$;

create function public.jamals_group_track(p_group uuid,p_track text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 update public.jamals_groups set track=p_track where id=p_group and midterm_id is null and final_id is null;
 if not found then raise exception 'Set the level before scheduling'; end if;
end $$;

create function public.jamals_issue_attendance(p_exam uuid,p_students uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.jamals_exams%rowtype; names text[]; issued jsonb; batch uuid;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 select * into strict e from public.jamals_exams where id=p_exam and enabled and archived_at is null
  and public.jamals_managed_exam(id) and exam_date=(now() at time zone 'Asia/Tashkent')::date for update;
 select array_agg(student_name order by student_name) into names from public.jamals_rosters
 where id=any(p_students) and group_name=e.group_name and level=e.level and not banned;
 if coalesce(cardinality(names),0) not between 1 and 100 or cardinality(names)<>cardinality(p_students)
 then raise exception 'Select between 1 and 100 present students from this group'; end if;
 issued:=public.jamals_issue_named_codes(p_exam,names);
 insert into public.jamals_leaderboard_batches(group_name) values(e.group_name) returning id into batch;
 insert into public.jamals_leaderboard_members(code_hash,batch_id,student_name)
 select extensions.digest(item->>'code','sha256'),batch,item->>'student_name' from jsonb_array_elements(issued) j(item);
 return issued;
end $$;

create function public.jamals_staff_settings(p_action text,p_id uuid,p_minutes integer default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_action='archive' then
   perform 1 from public.jamals_exams where id=p_id and public.jamals_managed_exam(id) for update;
   if not found then raise exception 'Unknown exam'; end if;
   if exists(select 1 from public.jamals_attempts where exam_id=p_id and status='in_progress'
      and last_seen>clock_timestamp()-interval '1 minute') then raise exception 'Exam is running'; end if;
   update public.jamals_exams set enabled=false,archived_at=clock_timestamp() where id=p_id;
 elsif p_action='delete_unused' then
   perform 1 from public.jamals_exams where id=p_id and public.jamals_managed_exam(id) for update;
   if not found then raise exception 'Unknown exam'; end if;
   if exists(select 1 from public.jamals_codes where exam_id=p_id)
    or exists(select 1 from public.jamals_attempts where exam_id=p_id) then
     raise exception 'This exam has codes or attempts. Archive it instead.';
   end if;
   update public.jamals_groups set midterm_id=null where midterm_id=p_id;
   update public.jamals_groups set final_id=null where final_id=p_id;
   delete from public.jamals_questions where exam_id=p_id;
   delete from public.jamals_exams where id=p_id;
 elsif p_action='accommodation' then
   if p_minutes is null or p_minutes not between 0 and 60 then raise exception 'Invalid extra time'; end if;
   update public.jamals_rosters set extra_minutes=p_minutes where id=p_id;
 elsif p_action='clear_snapshots' then
   delete from public.jamals_evidence e using public.jamals_attempts a
   where e.attempt_id=a.id and a.exam_id=p_id and a.status<>'in_progress';
 else raise exception 'Invalid action'; end if;
 insert into public.jamals_audit(actor,action,reason) values(auth.uid(),'staff_settings:'||p_action,p_id::text);
end $$;

create function public.jamals_enroll_students(p_group uuid,p_names text[])
returns void language plpgsql security definer set search_path='' as $$
declare g public.jamals_groups%rowtype; assigned_teacher text; staff_role text;
begin
 select * into strict g from public.jamals_groups where id=p_group for update;
 staff_role:=coalesce(public.jamals_role(),'');
 if staff_role not in ('Admin','Proctor') and
   (staff_role<>'Teacher' or auth.uid() is distinct from g.teacher_id) then raise exception 'Staff required'; end if;
 if coalesce(cardinality(p_names),0) not between 1 and 200 or exists(
   select 1 from unnest(p_names) n where n is null or length(btrim(n)) not between 1 and 100
 ) then raise exception 'Enter 1 to 200 student names, up to 100 characters each'; end if;
 select display_name into assigned_teacher from public.jamals_staff where user_id=g.teacher_id;
 insert into public.jamals_rosters(student_name,group_name,level,teacher_name)
 select n.name,g.name,'Foundation',coalesce(assigned_teacher,'Unassigned')
 from (select min(btrim(name)) as name from unnest(p_names) as input(name) group by lower(btrim(name))) n
 where not exists(select 1 from public.jamals_rosters r where r.group_name=g.name and r.level='Foundation'
   and lower(btrim(r.student_name))=lower(n.name));
end $$;

create function public.jamals_capture_extra_time()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 select coalesce(max(r.extra_minutes),0) into new.extra_minutes
 from public.jamals_rosters r join public.jamals_exams e on e.group_name=r.group_name and e.level=r.level
 where e.id=new.exam_id and lower(btrim(r.student_name))=lower(btrim(new.student_name));
 return new;
end $$;
create trigger jamals_capture_extra_time before insert on public.jamals_attempts
for each row execute function public.jamals_capture_extra_time();

create function public.jamals_clear_finished_snapshots()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.jamals_evidence where attempt_id=new.id;
 return new;
end $$;
create trigger jamals_clear_finished_snapshots after update of status on public.jamals_attempts
for each row when (old.status='in_progress' and new.status<>'in_progress')
execute function public.jamals_clear_finished_snapshots();

create policy jamals_live_snapshots_only on public.jamals_evidence as restrictive
for select to authenticated using (exists(select 1 from public.jamals_attempts a
 where a.id=attempt_id and a.status='in_progress' and a.last_seen>now()-interval '1 minute'));

do $$
declare d text; updated text;
begin
 d:=pg_get_functiondef('public.jamals_issue_named_codes(uuid,text[])'::regprocedure);
 updated:=replace(d,$q$id='db033254-344c-4d74-9f67-8c981fa24c30'$q$,'public.jamals_managed_exam(id)');
 if updated=d then raise exception 'Unexpected named issuer'; end if;
 execute updated;
 d:=pg_get_functiondef('public.jamals_foundation_devices(text,text,integer)'::regprocedure);
 updated:=replace(d,'then clock_timestamp() else module_started_at','then clock_timestamp()+make_interval(mins=>a.extra_minutes) else module_started_at');
 if updated=d then raise exception 'Unexpected device timer'; end if;
 execute updated;
 d:=pg_get_functiondef('public.jamals_advance(text)'::regprocedure);
 updated:=replace(d,'module_started_at=now()','module_started_at=now()+make_interval(mins=>case when next_module=''break'' then 0 else a.extra_minutes end)');
 if updated=d then raise exception 'Unexpected advance timer'; end if;
 execute updated;
end $$;

revoke all on function public.jamals_bank(uuid,jsonb),public.jamals_group_track(uuid,text),public.jamals_schedule_bank(uuid,text,date),
 public.jamals_issue_attendance(uuid,uuid[]),public.jamals_enroll_students(uuid,text[]),public.jamals_staff_settings(text,uuid,integer),
 public.jamals_capture_extra_time(),public.jamals_clear_finished_snapshots() from public,anon,authenticated;
grant execute on function public.jamals_bank(uuid,jsonb),public.jamals_group_track(uuid,text),public.jamals_schedule_bank(uuid,text,date),
 public.jamals_issue_attendance(uuid,uuid[]),public.jamals_enroll_students(uuid,text[]),public.jamals_staff_settings(text,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
