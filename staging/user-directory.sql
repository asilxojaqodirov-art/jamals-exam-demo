begin;
alter table public.jamals_staff add column banned boolean not null default false;
alter table public.jamals_staff add column subjects text[] not null default '{}';
create table public.jamals_teacher_groups (
 teacher_id uuid not null references public.jamals_staff(user_id),
 group_id uuid not null references public.jamals_groups(id),
 primary key(teacher_id,group_id)
);
alter table public.jamals_teacher_groups enable row level security;
revoke all on public.jamals_teacher_groups from public,anon,authenticated;
insert into public.jamals_teacher_groups select teacher_id,id from public.jamals_groups where teacher_id is not null;

create or replace function public.jamals_role()
returns text language sql stable security definer set search_path='' as $$
 select role from public.jamals_staff where user_id=(select auth.uid()) and not banned
$$;

create function public.jamals_user_directory()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 return (select coalesce(jsonb_agg(info order by info->>'name'),'[]'::jsonb) from (
  select jsonb_build_object('id',r.id,'kind','Student','name',r.student_name,'groups',jsonb_build_array(g.id),
    'level',g.track,'banned',r.banned,'reason',r.ban_reason) as info
  from public.jamals_rosters r join public.jamals_groups g on g.name=r.group_name and r.level='Foundation'
  union all
  select jsonb_build_object('id',s.user_id,'kind',s.role,'name',s.display_name,'banned',s.banned,'subjects',s.subjects,
    'groups',array(select group_id from public.jamals_teacher_groups j where j.teacher_id=s.user_id
      union select id from public.jamals_groups j where j.teacher_id=s.user_id))
  from public.jamals_staff s
 ) records);
end $$;

create function public.jamals_save_user(p_id uuid,p_kind text,p_name text,p_email text,p_groups uuid[],p_subjects text[])
returns void language plpgsql security definer set search_path='' as $$
declare g public.jamals_groups%rowtype; staff_id uuid; previous public.jamals_rosters%rowtype; primary_teacher uuid;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if coalesce(length(btrim(p_name)),0) not between 1 and 100 then raise exception 'Enter a name'; end if;
 if p_kind='Student' then
   if cardinality(p_groups) is distinct from 1 then raise exception 'Choose one student group'; end if;
   select * into strict g from public.jamals_groups where id=p_groups[1] for update;
   if p_id is null then
     perform public.jamals_enroll_students(g.id,array[p_name]);
   else
     select * into strict previous from public.jamals_rosters where id=p_id for update;
     if exists(select 1 from public.jamals_rosters where group_name=g.name and level='Foundation' and id<>p_id
       and lower(btrim(student_name))=lower(btrim(p_name))) then raise exception 'Student already enrolled'; end if;
     if (g.name,btrim(p_name)) is distinct from (previous.group_name,previous.student_name) and exists(
       select 1 from public.jamals_codes c join public.jamals_exams e on e.id=c.exam_id
       where c.burned_at is null and e.enabled and e.exam_date>=(now() at time zone 'Asia/Tashkent')::date
         and e.group_name=previous.group_name and lower(c.student_name)=lower(previous.student_name))
     then raise exception 'Student has an unused exam code'; end if;
     primary_teacher:=g.teacher_id;
     update public.jamals_rosters set student_name=btrim(p_name),group_name=g.name,level='Foundation',
       teacher_name=coalesce((select display_name from public.jamals_staff where user_id=primary_teacher),'Unassigned')
     where id=p_id;
   end if;
 elsif p_kind in ('Teacher','Proctor','Admin') then
   if p_id is null then
     select id into staff_id from auth.users where lower(email)=lower(btrim(p_email)) and email_confirmed_at is not null;
     if staff_id is null then raise exception 'Use a confirmed Supabase Auth email'; end if;
     insert into public.jamals_staff(user_id,role,display_name) values(staff_id,p_kind,btrim(p_name))
       on conflict(user_id) do nothing;
     if not found then raise exception 'This login is already in Users'; end if;
   else
     staff_id:=p_id;
     update public.jamals_staff set display_name=btrim(p_name)
     where user_id=staff_id and role=p_kind;
     if not found then raise exception 'Unknown staff record'; end if;
   end if;
   if p_kind='Teacher' then
     if exists(select 1 from unnest(p_subjects) subject where subject not in ('Reading','Writing','Math'))
     then raise exception 'Unknown subject'; end if;
     update public.jamals_staff set subjects=coalesce(p_subjects,'{}') where user_id=staff_id;
     delete from public.jamals_teacher_groups where teacher_id=staff_id;
     insert into public.jamals_teacher_groups select staff_id,id from public.jamals_groups where id=any(p_groups);
   end if;
 else raise exception 'Unknown role'; end if;
end $$;

create function public.jamals_user_ban(p_id uuid,p_kind text,p_banned boolean,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_kind='Student' then perform public.jamals_set_ban(p_id,p_banned,p_reason);
 else
   if p_id=auth.uid() then raise exception 'You cannot ban your own login'; end if;
   if nullif(btrim(p_reason),'') is null then raise exception 'Give a reason'; end if;
   update public.jamals_staff set banned=p_banned where user_id=p_id and role=p_kind;
   if found then
     insert into public.jamals_audit(actor,action,reason,new_scores)
     values(auth.uid(),case when p_banned then 'STAFF_BANNED' else 'STAFF_UNBANNED' end,
       btrim(p_reason),jsonb_build_object('user_id',p_id));
   end if;
 end if;
end $$;

create or replace function public.jamals_observer_identity(p_attempt uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('attempt_id',a.id,'observer_id',auth.uid())
 from public.jamals_attempts a
 where a.id=p_attempt and a.status='in_progress'
   and a.last_seen>now()-interval '30 seconds' and public.jamals_managed_exam(a.exam_id)
   and (public.jamals_role() in ('Admin','Proctor') or
     (public.jamals_role()='Teacher' and exists(select 1 from public.jamals_groups g
       where a.exam_id in (g.midterm_id,g.final_id) and (g.teacher_id=auth.uid() or exists(
        select 1 from public.jamals_teacher_groups j where j.group_id=g.id and j.teacher_id=auth.uid())))))
$$;

revoke all on function public.jamals_user_directory(),public.jamals_save_user(uuid,text,text,text,uuid[],text[]),
 public.jamals_user_ban(uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.jamals_user_directory(),public.jamals_save_user(uuid,text,text,text,uuid[],text[]),
 public.jamals_user_ban(uuid,text,boolean,text) to authenticated;
notify pgrst,'reload schema';
commit;
