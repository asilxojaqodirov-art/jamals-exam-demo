begin;
create table public.jamals_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  teacher_id uuid references public.jamals_staff(user_id),
  midterm_id uuid unique references public.jamals_exams(id),
  final_id uuid unique references public.jamals_exams(id)
);
create unique index jamals_groups_name_key on public.jamals_groups(lower(name));
alter table public.jamals_groups enable row level security;
revoke all on public.jamals_groups from public, anon, authenticated;

insert into public.jamals_groups(name)
select min(group_name) from public.jamals_rosters
where level='Foundation' and length(btrim(group_name)) between 1 and 80
group by lower(group_name);
insert into public.jamals_groups(name,midterm_id)
select group_name,id from public.jamals_exams where id='db033254-344c-4d74-9f67-8c981fa24c30'
on conflict(lower(name)) do update set midterm_id=excluded.midterm_id;

create function public.jamals_managed_exam(p_exam uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.jamals_groups where p_exam in (midterm_id,final_id))
$$;

create function public.jamals_group_catalog()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(public.jamals_role(),'') not in ('Admin','Proctor','Teacher') then raise exception 'Staff required'; end if;
 return jsonb_build_object(
   'groups',(select coalesce(jsonb_agg(to_jsonb(g) order by g.name),'[]'::jsonb) from public.jamals_groups g),
   'teachers',(select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',display_name) order by display_name),'[]'::jsonb)
      from public.jamals_staff where role='Teacher'));
end;
$$;

create function public.jamals_manage_group(p_action text,p_group uuid,p_name text,p_teacher uuid,p_date date)
returns uuid language plpgsql security definer set search_path='' as $$
declare g public.jamals_groups%rowtype; assigned_teacher text; exam uuid; inserted integer;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_action='create' then
   insert into public.jamals_groups(name) values(btrim(p_name)) returning id into g.id;
   return g.id;
 end if;
 select * into strict g from public.jamals_groups where id=p_group for update;
 if p_action='teacher' then
   select display_name into strict assigned_teacher from public.jamals_staff where user_id=p_teacher and role='Teacher';
   update public.jamals_groups set teacher_id=p_teacher where id=g.id;
   update public.jamals_rosters set teacher_name=assigned_teacher where group_name=g.name and level='Foundation';
   update public.jamals_exams set teacher=assigned_teacher where id in (g.midterm_id,g.final_id);
 elsif p_action='student' then
   if coalesce(length(btrim(p_name)),0) not between 1 and 120 then raise exception 'Student name required'; end if;
   if exists(select 1 from public.jamals_rosters where group_name=g.name and level='Foundation'
      and lower(btrim(student_name))=lower(btrim(p_name))) then raise exception 'Student already enrolled'; end if;
   select display_name into assigned_teacher from public.jamals_staff where user_id=g.teacher_id;
   insert into public.jamals_rosters(student_name,group_name,level,teacher_name)
     values(btrim(p_name),g.name,'Foundation',coalesce(assigned_teacher,'Unassigned'));
 elsif p_action='midterm' then
   if g.midterm_id is not null then raise exception 'Midterm already scheduled'; end if;
   if p_date is null or p_date < (now() at time zone 'Asia/Tashkent')::date then raise exception 'Choose today or a future date'; end if;
   select display_name into assigned_teacher from public.jamals_staff where user_id=g.teacher_id;
   insert into public.jamals_exams(title,level,exam_date,group_name,teacher,enabled)
     values('Foundation Midterm · 90 questions','Foundation',p_date,g.name,coalesce(assigned_teacher,'Unassigned'),true)
     returning id into exam;
   insert into public.jamals_questions(exam_id,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link)
     select exam,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link
     from public.jamals_questions where exam_id='db033254-344c-4d74-9f67-8c981fa24c30' order by id;
   get diagnostics inserted=row_count;
   if inserted<>90 then raise exception 'Midterm bank is incomplete'; end if;
   update public.jamals_groups set midterm_id=exam where id=g.id;
 else raise exception 'Invalid group action';
 end if;
 return g.id;
end;
$$;

-- Keep the live functions' existing gates, timers and scoring while recognizing managed exams.
do $$
declare fn record; definition text; original text;
begin
 for fn in select oid,proname from pg_proc where pronamespace='public'::regnamespace
   and proname in ('jamals_claim_before_groups','jamals_advance','jamals_answer','jamals_foundation_devices',
      'jamals_foundation_evidence','jamals_media_identity','jamals_question','jamals_submit')
 loop
   definition:=pg_get_functiondef(fn.oid);
   original:=definition;
   if fn.proname='jamals_claim_before_groups' then
     definition:=replace(definition,$p$exam_id='db033254-344c-4d74-9f67-8c981fa24c30'::uuid$p$,'exam_id=e.id');
     definition:=replace(definition,$p$id='db033254-344c-4d74-9f67-8c981fa24c30'::uuid$p$,'public.jamals_managed_exam(id)');
   else
     definition:=regexp_replace(definition,$p$a\.exam_id\s*=\s*'db033254-344c-4d74-9f67-8c981fa24c30'::uuid$p$,
       'public.jamals_managed_exam(a.exam_id)','g');
     definition:=regexp_replace(definition,$p$exam_id\s*=\s*'db033254-344c-4d74-9f67-8c981fa24c30'(::uuid)?$p$,
       'public.jamals_managed_exam(exam_id)','g');
   end if;
   if definition=original or strpos(definition,'db033254-344c-4d74-9f67-8c981fa24c30')>0 then
     raise exception 'Unexpected exam gate in %',fn.proname;
   end if;
   execute definition;
 end loop;
end;
$$;

revoke all on function public.jamals_managed_exam(uuid),public.jamals_group_catalog(),
  public.jamals_manage_group(text,uuid,text,uuid,date) from public,anon,authenticated;
grant execute on function public.jamals_group_catalog(),public.jamals_manage_group(text,uuid,text,uuid,date) to authenticated;
notify pgrst,'reload schema';
commit;
