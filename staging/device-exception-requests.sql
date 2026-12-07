begin;
create table if not exists public.jamals_device_exception_requests (
 id uuid primary key default gen_random_uuid(),
 attempt_id uuid not null references public.jamals_attempts(id) on delete cascade,
 student_name text not null,
 group_name text not null,
 camera boolean not null,
 mic boolean not null,
 student_reason text not null check(student_reason in ('Medical','Learning support','Other')),
 student_note text not null check(length(student_note) between 1 and 400),
 status text not null default 'pending' check(status in ('pending','approved','denied')),
 created_at timestamptz not null default clock_timestamp(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id),
 review_note text
);
create unique index if not exists jamals_one_pending_device_request_per_attempt
 on public.jamals_device_exception_requests(attempt_id) where status='pending';
alter table public.jamals_device_exception_requests enable row level security;
revoke all on public.jamals_device_exception_requests from public,anon,authenticated;

create or replace function public.jamals_device_exception_requests(
 p_action text,p_token text default null,p_request uuid default null,p_camera boolean default null,
 p_mic boolean default null,p_reason text default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype; q public.jamals_device_exception_requests%rowtype; roster uuid; current_status text;
begin
 if p_action='request' then
  select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update;
  if not found then raise exception 'No active attempt'; end if;
  if p_camera is distinct from true and p_mic is distinct from true then raise exception 'Select a device'; end if;
  if p_reason not in ('Medical','Learning support','Other') or coalesce(length(btrim(p_note)),0) not between 1 and 400 then raise exception 'Reason and explanation required'; end if;
  select * into q from public.jamals_device_exception_requests where attempt_id=a.id and status='pending';
  if not found then
   insert into public.jamals_device_exception_requests(attempt_id,student_name,group_name,camera,mic,student_reason,student_note)
   select a.id,a.student_name,e.group_name,p_camera,p_mic,p_reason,btrim(p_note) from public.jamals_exams e where e.id=a.exam_id returning * into q;
  end if;
  return jsonb_build_object('id',q.id,'status',q.status);
 elsif p_action='status' then
  select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256');
  if not found then raise exception 'Invalid session'; end if;
  select status into current_status from public.jamals_device_exception_requests where attempt_id=a.id order by created_at desc limit 1;
  return jsonb_build_object('status',coalesce(current_status,'none'),'camera_exempt',a.camera_exempt,'mic_exempt',a.mic_exempt);
 elsif public.jamals_role() is distinct from 'Admin' then
  raise exception 'Admin required';
 elsif p_action='list' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'attempt_id',r.attempt_id,'student_name',r.student_name,'group_name',r.group_name,'camera',r.camera,'mic',r.mic,'student_reason',r.student_reason,'student_note',r.student_note,'created_at',r.created_at) order by r.created_at),'[]') from public.jamals_device_exception_requests r where r.status='pending');
 elsif p_action in ('approve','deny') then
  select * into q from public.jamals_device_exception_requests where id=p_request and status='pending' for update;
  if not found then raise exception 'Request is no longer pending'; end if;
  if p_action='approve' then
   select r.id into roster from public.jamals_rosters r where lower(btrim(r.student_name))=lower(btrim(q.student_name)) and lower(btrim(r.group_name))=lower(btrim(q.group_name)) order by r.created_at desc limit 1 for update;
   if roster is null then raise exception 'Student roster record not found'; end if;
   update public.jamals_rosters set camera_exempt=camera_exempt or q.camera,mic_exempt=mic_exempt or q.mic where id=roster;
   update public.jamals_attempts set camera_exempt=camera_exempt or q.camera,mic_exempt=mic_exempt or q.mic where id=q.attempt_id;
   insert into public.jamals_device_exemption_notes(roster_id,reason,note,updated_by)
   values(roster,q.student_reason,left('Student request: '||q.student_note,400),auth.uid())
   on conflict(roster_id) do update set reason=excluded.reason,note=excluded.note,updated_by=excluded.updated_by,updated_at=clock_timestamp();
   current_status:='approved';
  else current_status:='denied'; end if;
  update public.jamals_device_exception_requests set status=current_status,reviewed_at=clock_timestamp(),reviewed_by=auth.uid(),review_note=p_note where id=q.id;
  insert into public.jamals_audit(actor,action,attempt_id,reason,new_scores)
  values(auth.uid(),case when current_status='approved' then 'DEVICE_EXCEPTION_REQUEST_APPROVED' else 'DEVICE_EXCEPTION_REQUEST_DENIED' end,q.attempt_id,
   'Student device request',jsonb_build_object('request_id',q.id,'camera',q.camera,'mic',q.mic,'student_reason',q.student_reason,'student_note',q.student_note));
  return jsonb_build_object('status',current_status);
 end if;
 raise exception 'Invalid device request action';
end $$;
revoke all on function public.jamals_device_exception_requests(text,text,uuid,boolean,boolean,text,text) from public,anon,authenticated;
grant execute on function public.jamals_device_exception_requests(text,text,uuid,boolean,boolean,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
