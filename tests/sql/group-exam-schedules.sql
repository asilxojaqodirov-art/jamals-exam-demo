begin;
select set_config('request.jwt.claim.sub',(select user_id::text from public.jamals_staff where role='Admin' and not banned limit 1),true);
do $$
declare bank uuid; ga uuid; gb uuid; a uuid; b uuid; j jsonb; before_day date; rejected boolean;
begin
 select e.id into strict bank from public.jamals_exam_catalog c join public.jamals_exams e on e.id=c.exam_id where e.title='Foundation Midterm' and c.removed_at is null;
 select id into strict ga from public.jamals_groups where name='[TEST] Bootcamp 1';
 select id into strict gb from public.jamals_groups where name='[TEST] Pre 2';
 a:=(public.jamals_schedules('save',bank,ga,'2026-12-10','09:00')#>>'{}')::uuid;
 b:=(public.jamals_schedules('save',bank,gb,'2026-12-12','10:30')#>>'{}')::uuid;
 perform public.jamals_schedules('save',bank,gb,'2026-12-13','11:45');
 if not exists(select 1 from public.jamals_exam_schedules where bank_id=bank and group_id=ga and scheduled_date='2026-12-10' and scheduled_time='09:00')
 or not exists(select 1 from public.jamals_exam_schedules where bank_id=bank and group_id=gb and scheduled_date='2026-12-13' and scheduled_time='11:45')
 or not exists(select 1 from public.jamals_exams where id=a and exam_date='2026-12-10')
 or not exists(select 1 from public.jamals_exams where id=b and exam_date='2026-12-13') then raise exception 'Pair isolation failed'; end if;
 j:=public.jamals_schedules();
 if (select count(*) from jsonb_array_elements(j->'rows') r where r->>'bank_id'=bank::text and r->>'group_id' in(ga::text,gb::text))<>2 then raise exception 'Schedule list failed'; end if;
 if not exists(select 1 from public.jamals_audit where action='schedule:save' and new_scores->>'group_id'=gb::text and old_scores->>'scheduled_date'='2026-12-12' and new_scores->>'date'='2026-12-13') then raise exception 'Audit failed'; end if;
 select exam_date into before_day from public.jamals_exams where id=bank;
 perform public.jamals_exam_manager('metadata',bank,'{"title":"Foundation Midterm"}');
 if (select exam_date from public.jamals_exams where id=bank)<>before_day then raise exception 'Name changed date'; end if;
 rejected:=false;
 begin perform public.jamals_exam_manager('date',bank,'{"date":"2026-12-15"}'); exception when others then rejected:=true; end;
 if not rejected then raise exception 'Catalog date still writable'; end if;
 perform public.jamals_schedules('delete',bank,gb);
 if not exists(select 1 from public.jamals_exam_schedules where bank_id=bank and group_id=gb and scheduled_date is null)
 or not exists(select 1 from public.jamals_exams where id=b and not enabled)
 or not exists(select 1 from public.jamals_exam_schedules where bank_id=bank and group_id=ga and scheduled_date='2026-12-10') then raise exception 'Delete isolation failed'; end if;
 perform public.jamals_schedules('save',bank,gb,'2026-12-13','11:45');
 if not public.jamals_managed_exam(b) then raise exception 'Managed exam missing'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 rejected:=false;
 begin perform public.jamals_schedules(); exception when others then rejected:=true; end;
 if not rejected then raise exception 'Unauthorized access'; end if;
end $$;
select 'PASS: independent dates/times, edit, delete, restore, audit, name-only metadata, forbidden catalog dates, unauthorized denial. Rolled back; no codes issued.' as verification;
rollback;
