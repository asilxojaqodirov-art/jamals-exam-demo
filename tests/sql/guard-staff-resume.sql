-- Transactional staging check for staging/guard-staff-resume.sql.
-- Run only after the migration is applied. Everything is rolled back.
begin;
select set_config('request.jwt.claim.sub',(select user_id::text from public.jamals_staff where role='Admin' and not banned limit 1),true);
do $$
declare bank uuid; grp uuid; run uuid; code text; token text; aid uuid; payload jsonb; started timestamptz; failed boolean;
begin
 select e.id into strict bank from public.jamals_exam_catalog c join public.jamals_exams e on e.id=c.exam_id where e.title='Foundation Midterm' and c.removed_at is null;
 insert into public.jamals_groups(name,staging_fixture) values('[TEST] Staff resume transactional QA',true) returning id into grp;
 run:=(public.jamals_schedules('save',bank,grp,(now() at time zone 'Asia/Tashkent')::date,'09:00')#>>'{}')::uuid;
 code:=public.jamals_issue_named_codes(run,array['[TEST] Staff resume QA'])->0->>'code';
 payload:=public.jamals_claim(code);token:=payload->>'token';
 if token is null then raise exception 'Claim failed'; end if;
 select id into strict aid from public.jamals_attempts where token_hash=extensions.digest(token,'sha256');
 perform public.jamals_foundation_devices(token,'ready',0);

 -- Not paused: refused.
 failed:=false; begin perform public.jamals_guard_staff_resume(aid,'Nothing to resume'); exception when others then failed:=true; end;
 if not failed then raise exception 'Resumed an attempt that was not paused'; end if;

 -- System-error pause: the student cannot self-resume without a face check.
 perform public.jamals_guard(token,'pause','FACE_CHECK_UNAVAILABLE',gen_random_uuid());
 update public.jamals_attempts set guard_paused_at=now()-interval '120 seconds' where id=aid;
 select module_started_at into started from public.jamals_attempts where id=aid;
 failed:=false; begin perform public.jamals_guard(token,'resume'); exception when others then failed:=true; end;
 if not failed then raise exception 'Self-resume worked without face check'; end if;

 -- Reason required.
 failed:=false; begin perform public.jamals_guard_staff_resume(aid,'  '); exception when others then failed:=true; end;
 if not failed then raise exception 'Empty reason accepted'; end if;

 -- Staff resume: unpaused, minutes given back, audited, grading untouched.
 payload:=public.jamals_guard_staff_resume(aid,'Face check broken, checked live video');
 if (payload->>'returned_seconds')::int < 119 then raise exception 'Lost minutes not returned'; end if;
 if (select guard_paused_at is not null or guard_proctor_required or guard_reason is not null from public.jamals_attempts where id=aid) then raise exception 'Still paused'; end if;
 if (select module_started_at-started < interval '119 seconds' from public.jamals_attempts where id=aid) then raise exception 'Timer not moved'; end if;
 if not exists(select 1 from public.jamals_audit where attempt_id=aid and action='GUARD_STAFF_RESUME' and reason='Face check broken, checked live video'
               and new_scores->>'paused_reason'='FACE_CHECK_UNAVAILABLE' and actor is not null) then raise exception 'Audit missing'; end if;
 if (select warnings<>0 or result is not null from public.jamals_attempts where id=aid) then raise exception 'Grading affected'; end if;
 payload:=public.jamals_guard(token,'status');
 if (payload->>'paused')::boolean then raise exception 'Student status still paused'; end if;

 -- Teacher (or no staff role) refused.
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 perform public.jamals_guard(token,'pause','TAB_SWITCH',gen_random_uuid());
 failed:=false; begin perform public.jamals_guard_staff_resume(aid,'Not staff'); exception when others then failed:=true; end;
 if not failed then raise exception 'Non-staff resumed'; end if;
end $$;
select 'PASS: refuses when not paused; system-error pause blocks self-resume; reason required; staff resume unpauses, returns minutes, audits, keeps grading; student status unpaused; non-staff refused. All rolled back.' as verification;
rollback;
