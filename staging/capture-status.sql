begin;
alter table public.jamals_evidence add column selfie_at timestamptz;
alter table public.jamals_evidence add column screen_at timestamptz;
do $$
declare d text; updated text;
begin
 d:=pg_get_functiondef('public.jamals_foundation_evidence(text,text,text)'::regprocedure);
 updated:=replace(d,'selfie_data,selfie_flag,updated_at)','selfie_data,selfie_flag,updated_at,selfie_at)');
 updated:=replace(updated,$q$'FACE_CHECK_UNAVAILABLE',clock_timestamp())$q$,$q$'FACE_CHECK_UNAVAILABLE',clock_timestamp(),clock_timestamp())$q$);
 updated:=replace(updated,'selfie_flag=excluded.selfie_flag,updated_at=','selfie_flag=excluded.selfie_flag,selfie_at=excluded.selfie_at,updated_at=');
 updated:=replace(updated,'snapshot_data,updated_at)','snapshot_data,updated_at,screen_at)');
 updated:=replace(updated,'values(a.id,p_image,clock_timestamp())','values(a.id,p_image,clock_timestamp(),clock_timestamp())');
 updated:=replace(updated,'snapshot_data=excluded.snapshot_data,updated_at=','snapshot_data=excluded.snapshot_data,screen_at=excluded.screen_at,updated_at=');
 if updated=d or strpos(updated,'selfie_at=excluded.selfie_at')=0 or strpos(updated,'screen_at=excluded.screen_at')=0
 then raise exception 'Unexpected evidence function'; end if;
 execute updated;
end $$;

create table public.jamals_attempt_accommodations (
 attempt_id uuid primary key references public.jamals_attempts(id) on delete cascade,
 category text not null check(category in ('Medical','Learning support','Other'))
);
alter table public.jamals_attempt_accommodations enable row level security;
revoke all on public.jamals_attempt_accommodations from public,anon,authenticated;
create function public.jamals_attempt_accommodation_note()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.extra_minutes>0 then
   insert into public.jamals_attempt_accommodations(attempt_id,category)
   select new.id,n.reason from public.jamals_exams e
   join public.jamals_rosters r on r.group_name=e.group_name and r.level=e.level
   join public.jamals_accommodation_notes n on n.roster_id=r.id
   where e.id=new.exam_id and lower(btrim(r.student_name))=lower(btrim(new.student_name))
   order by n.updated_at desc limit 1;
 end if;
 return new;
end $$;
create trigger jamals_attempt_accommodation_note after insert on public.jamals_attempts
for each row execute function public.jamals_attempt_accommodation_note();
create function public.jamals_accommodation_badges(p_attempts uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(attempt_id,category),'{}')
 from public.jamals_attempt_accommodations where attempt_id=any(p_attempts) and public.jamals_role()='Admin'
$$;
revoke all on function public.jamals_accommodation_badges(uuid[]),public.jamals_attempt_accommodation_note() from public,anon,authenticated;
grant execute on function public.jamals_accommodation_badges(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
