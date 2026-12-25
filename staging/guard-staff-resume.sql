-- Staging-only. Owner request 2026-12-26: a student must never stay stuck
-- because of a system error. Today a pause ends only when the student passes
-- a fresh face check (jamals_guard 'resume'). If the face check itself is
-- broken (FACE_CHECK_UNAVAILABLE: camera not ready, face model did not load),
-- that never happens, and jamals_guard_release only clears the proctor flag.
--
-- New: jamals_guard_staff_resume(attempt, reason)
--  * Admin or Proctor only (same check as jamals_guard_release)
--  * reason required, 3 to 400 characters
--  * ends any active pause and gives the lost minutes back
--    (module_started_at moves forward by the paused time, like 'resume')
--  * writes GUARD_STAFF_RESUME to jamals_audit: who, which attempt, why,
--    what the pause reason was, how many seconds were given back
--  * changes no scores, warnings or results
-- The student page checks every 4 seconds while paused and closes the pause
-- screen by itself once this has run.
-- Rollback: staging/guard-staff-resume-rollback.sql
begin;
create or replace function public.jamals_guard_staff_resume(p_attempt uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a public.jamals_attempts%rowtype;
 note text := btrim(coalesce(p_reason,''));
 lost interval;
 returned integer;
begin
 if coalesce(public.jamals_role(),'') not in ('Admin','Proctor') then raise exception 'Proctor required'; end if;
 if length(note) not between 3 and 400 then raise exception 'Review reason required'; end if;
 select * into a from public.jamals_attempts where id=p_attempt and status='in_progress' for update;
 if not found then raise exception 'Active attempt required'; end if;
 if a.guard_paused_at is null then raise exception 'Attempt is not paused'; end if;
 lost := greatest(clock_timestamp()-a.guard_paused_at, interval '0');
 returned := round(extract(epoch from lost))::integer;
 update public.jamals_attempts
    set module_started_at=module_started_at+lost,
        guard_paused_at=null,
        guard_reason=null,
        guard_proctor_required=false
  where id=a.id;
 insert into public.jamals_audit(actor,action,attempt_id,reason,new_scores)
 values(auth.uid(),'GUARD_STAFF_RESUME',a.id,note,
        jsonb_build_object('paused_reason',a.guard_reason,'paused_at',a.guard_paused_at,'returned_seconds',returned));
 return jsonb_build_object('paused',false,'returned_seconds',returned);
end $$;
revoke all on function public.jamals_guard_staff_resume(uuid,text) from public, anon;
grant execute on function public.jamals_guard_staff_resume(uuid,text) to authenticated;
commit;
