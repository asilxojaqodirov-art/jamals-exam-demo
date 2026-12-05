begin;
alter table public.jamals_attempts add column guard_paused_at timestamptz,
 add column guard_proctor_required boolean not null default false,
 add column guard_warnings integer not null default 0,
 add column guard_reason text,
 add column guard_face_ok_at timestamptz;
create function public.jamals_guard(p_token text,p_action text default 'status',p_reason text default null,p_event uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype; repeats integer;
begin
 select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256') for update;
 if not found or not public.jamals_managed_exam(a.exam_id) then raise exception 'Invalid session'; end if;
 if a.status='in_progress' then
  if p_action in ('warning','pause') then
   if p_reason is null or p_reason not in ('FACE_CHECK_MISSING','MULTIPLE_FACES','SCREEN_RECORDING_DETECTED','FACE_CHECK_UNAVAILABLE','TAB_SWITCH','ALT_F4','QUIT_ATTEMPT','APP_SWITCH','BLOCKED_SHORTCUT') or p_event is null then raise exception 'Invalid guard event'; end if;
   if p_action='warning' and not exists(select 1 from public.jamals_audit where attempt_id=a.id and action='GUARD_WARNING' and new_scores->>'event'=p_event::text) then
    -- Count warnings separately from the grading/disqualification counter.
    insert into public.jamals_audit(action,attempt_id,reason,new_scores) values('GUARD_WARNING',a.id,p_reason,jsonb_build_object('event',p_event));
    update public.jamals_attempts set guard_warnings=guard_warnings+1,guard_reason=p_reason where id=a.id;
   end if;
   select count(*) into repeats from public.jamals_audit where attempt_id=a.id and action='GUARD_WARNING' and reason=p_reason;
   if p_action='pause' or repeats>=3 or p_reason='TAB_SWITCH' then
    update public.jamals_attempts set guard_paused_at=coalesce(guard_paused_at,clock_timestamp()),
     guard_proctor_required=guard_proctor_required or repeats>=3,guard_reason=p_reason where id=a.id;
    if a.guard_paused_at is null then insert into public.jamals_audit(action,attempt_id,reason) values('GUARD_PAUSED',a.id,p_reason); end if;
   end if;
  elsif p_action='face_ok' then
   update public.jamals_attempts set guard_face_ok_at=clock_timestamp(),guard_reason=case when guard_paused_at is null then null else guard_reason end where id=a.id;
  elsif p_action='face_bad' then
   update public.jamals_attempts set guard_face_ok_at=null where id=a.id;
  elsif p_action='resume' then
   if a.guard_paused_at is not null then
    if a.guard_proctor_required or a.guard_face_ok_at is null or a.guard_face_ok_at<clock_timestamp()-interval '6 seconds'
      or a.guard_paused_at>clock_timestamp()-interval '5 seconds' then raise exception 'Proctor or fresh face check required'; end if;
    update public.jamals_attempts set module_started_at=module_started_at+(clock_timestamp()-guard_paused_at),guard_paused_at=null,guard_reason=null where id=a.id;
    insert into public.jamals_audit(action,attempt_id,reason) values('GUARD_RESUMED',a.id,'Five seconds and fresh face check');
   end if;
  elsif p_action<>'status' then raise exception 'Invalid guard action'; end if;
 end if;
 select * into a from public.jamals_attempts where id=a.id;
 return jsonb_build_object('paused',a.guard_paused_at is not null,'proctor_required',a.guard_proctor_required,
 'warnings',a.guard_warnings,'reason',a.guard_reason,'status',a.status,'result',a.result,'module_started_at',a.module_started_at);
end $$;
create function public.jamals_guard_release(p_attempt uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce(public.jamals_role(),'') not in ('Admin','Proctor') then raise exception 'Proctor required'; end if;
 if coalesce(length(btrim(p_reason)),0) not between 3 and 400 then raise exception 'Review reason required'; end if;
 update public.jamals_attempts set guard_proctor_required=false where id=p_attempt and status='in_progress';
 if not found then raise exception 'Active attempt required'; end if;
 insert into public.jamals_audit(actor,action,attempt_id,reason) values(auth.uid(),'GUARD_PROCTOR_RELEASE',p_attempt,btrim(p_reason));
end $$;
revoke all on function public.jamals_guard(text,text,text,uuid),public.jamals_guard_release(uuid,text) from public,anon,authenticated;
grant execute on function public.jamals_guard(text,text,text,uuid) to anon,authenticated;
grant execute on function public.jamals_guard_release(uuid,text) to authenticated;
-- Existing answer/advance/submit gates now also enforce a server-side guard pause.
create or replace function public.jamals_foundation_ready(p_attempt uuid)
returns boolean language sql set search_path='' as $$
 select coalesce((select action='DEVICES_READY' from public.jamals_audit
 where attempt_id=p_attempt and action in ('DEVICES_READY','DEVICES_DROPPED') order by at desc,id desc limit 1),false)
 and exists(select 1 from public.jamals_attempts where id=p_attempt and guard_paused_at is null)
$$;
do $$ declare d text; begin
 d:=pg_get_functiondef('public.jamals_abort(text,text)'::regprocedure);
 d:=replace(d,'''window_close'',''alt_f4'',''test_mode''','''window_close'',''alt_f4'',''test_mode'',''process_interrupted'',''confirmed_quit''');
 execute d;
end $$;
notify pgrst,'reload schema';
commit;
