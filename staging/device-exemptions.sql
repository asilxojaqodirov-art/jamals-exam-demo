begin;
alter table public.jamals_rosters add column if not exists camera_exempt boolean not null default false;
alter table public.jamals_rosters add column if not exists mic_exempt boolean not null default false;
alter table public.jamals_attempts add column if not exists camera_exempt boolean not null default false;
alter table public.jamals_attempts add column if not exists mic_exempt boolean not null default false;

create table if not exists public.jamals_device_exemption_notes (
 roster_id uuid primary key references public.jamals_rosters(id) on delete cascade,
 reason text not null check(reason in ('Medical','Learning support','Other')),
 note text not null check(length(note) between 1 and 400),
 updated_by uuid references auth.users(id),
 updated_at timestamptz not null default clock_timestamp()
);
alter table public.jamals_device_exemption_notes enable row level security;
revoke all on public.jamals_device_exemption_notes from public,anon,authenticated;

create or replace function public.jamals_device_exemptions(
 p_student uuid default null,p_camera boolean default null,p_mic boolean default null,
 p_reason text default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_student is null then
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.student_name),'[]') from (
   select r.id,r.student_name,r.group_name,r.camera_exempt,r.mic_exempt,n.reason,n.note,n.updated_by,n.updated_at
   from public.jamals_rosters r left join public.jamals_device_exemption_notes n on n.roster_id=r.id
   where r.camera_exempt or r.mic_exempt
  ) x);
 end if;
 if p_camera is null or p_mic is null then raise exception 'Choose device exceptions'; end if;
 if (p_camera or p_mic) and (p_reason is null or p_reason not in ('Medical','Learning support','Other')
      or coalesce(length(btrim(p_note)),0) not between 1 and 400) then raise exception 'Reason and note required'; end if;
 update public.jamals_rosters set camera_exempt=p_camera,mic_exempt=p_mic where id=p_student;
 if not found then raise exception 'Unknown student'; end if;
 if p_camera or p_mic then
  insert into public.jamals_device_exemption_notes(roster_id,reason,note,updated_by)
  values(p_student,p_reason,btrim(p_note),auth.uid())
  on conflict(roster_id) do update set reason=excluded.reason,note=excluded.note,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 else
  delete from public.jamals_device_exemption_notes where roster_id=p_student;
 end if;
 insert into public.jamals_audit(actor,action,reason,new_scores)
 values(auth.uid(),case when p_camera or p_mic then 'DEVICE_EXCEPTION_SAVED' else 'DEVICE_EXCEPTION_REMOVED' end,
  'Admin-approved device exception',jsonb_build_object('roster_id',p_student,'camera_exempt',p_camera,'mic_exempt',p_mic,'reason',p_reason,'note',p_note));
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.jamals_device_exemptions(uuid,boolean,boolean,text,text) from public,anon,authenticated;
grant execute on function public.jamals_device_exemptions(uuid,boolean,boolean,text,text) to authenticated;

do $migration$
declare d text; updated text;
begin
 d:=pg_get_functiondef('public.jamals_claim(text)'::regprocedure);
 updated:=replace(d,
  '  return claimed;',
  $replacement$  if claimed->>'ok'='true' then
    update public.jamals_attempts a set
      camera_exempt=coalesce((select r.camera_exempt from public.jamals_rosters r join public.jamals_exams e on lower(btrim(e.group_name))=lower(btrim(r.group_name)) where r.student_name=a.student_name and e.id=a.exam_id order by r.created_at desc limit 1),false),
      mic_exempt=coalesce((select r.mic_exempt from public.jamals_rosters r join public.jamals_exams e on lower(btrim(e.group_name))=lower(btrim(r.group_name)) where r.student_name=a.student_name and e.id=a.exam_id order by r.created_at desc limit 1),false)
    where a.id=(claimed->>'attempt_id')::uuid;
    claimed:=claimed || jsonb_build_object(
      'camera_exempt',(select camera_exempt from public.jamals_attempts where id=(claimed->>'attempt_id')::uuid),
      'mic_exempt',(select mic_exempt from public.jamals_attempts where id=(claimed->>'attempt_id')::uuid));
  end if;
  return claimed;$replacement$);
 if updated=d then raise exception 'Could not safely add claim accommodation handoff'; end if;
 execute updated;
end
$migration$;
notify pgrst,'reload schema';
commit;
