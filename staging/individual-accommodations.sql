begin;

create table public.jamals_accommodation_notes (
 roster_id uuid primary key references public.jamals_rosters(id) on delete cascade,
 reason text not null check(reason in ('Medical','Learning support','Other')),
 note text not null check(length(note) between 1 and 400),
 updated_by uuid references auth.users(id),
 updated_at timestamptz not null default clock_timestamp()
);
alter table public.jamals_accommodation_notes enable row level security;
revoke all on public.jamals_accommodation_notes from public,anon,authenticated;

create function public.jamals_accommodations(p_student uuid default null,p_minutes integer default null,
 p_reason text default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_student is null then
   return (select coalesce(jsonb_agg(to_jsonb(x) order by x.student_name),'[]') from (
     select r.id,r.student_name,r.group_name,r.extra_minutes,n.reason,n.note,n.updated_at,s.display_name as updated_by
     from public.jamals_rosters r left join public.jamals_accommodation_notes n on n.roster_id=r.id
     left join public.jamals_staff s on s.user_id=n.updated_by where r.extra_minutes>0
   ) x);
 end if;
 if p_minutes is null or p_minutes not between 0 and 60 then raise exception 'Choose 0 to 60 extra minutes'; end if;
 if p_minutes>0 and (p_reason is null or p_reason not in ('Medical','Learning support','Other')
      or coalesce(length(btrim(p_note)),0) not between 1 and 400) then raise exception 'Select a reason and enter a note'; end if;
 update public.jamals_rosters set extra_minutes=p_minutes where id=p_student;
 if not found then raise exception 'Unknown student'; end if;
 if p_minutes=0 then
   delete from public.jamals_accommodation_notes where roster_id=p_student;
 else
   insert into public.jamals_accommodation_notes(roster_id,reason,note,updated_by)
   values(p_student,p_reason,btrim(p_note),auth.uid())
   on conflict(roster_id) do update set reason=excluded.reason,note=excluded.note,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 end if;
 insert into public.jamals_audit(actor,action,reason,new_scores)
 values(auth.uid(),case when p_minutes=0 then 'ACCOMMODATION_REMOVED' else 'ACCOMMODATION_SAVED' end,
    'Individual accommodation',jsonb_build_object('roster_id',p_student,'extra_minutes',p_minutes));
 return to_jsonb(p_student);
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.jamals_staff_settings(text,uuid,integer)'::regprocedure);
 d:=replace(d,'update public.jamals_rosters set extra_minutes=p_minutes where id=p_id;',
  'raise exception ''Use accommodations with a reason'';');
 execute d;
end $$;
revoke all on function public.jamals_accommodations(uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.jamals_accommodations(uuid,integer,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
