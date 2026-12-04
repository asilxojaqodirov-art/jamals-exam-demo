create or replace function public.jamals_observer_identity(p_attempt uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('attempt_id',a.id,'observer_id',auth.uid())
 from public.jamals_attempts a
 where a.id=p_attempt and a.status='in_progress'
   and a.last_seen>now()-interval '30 seconds' and public.jamals_managed_exam(a.exam_id)
   and (public.jamals_role() in ('Admin','Proctor') or
     (public.jamals_role()='Teacher' and exists(select 1 from public.jamals_groups g
       where a.exam_id in (g.midterm_id,g.final_id) and g.teacher_id=auth.uid())))
$$;
revoke all on function public.jamals_observer_identity(uuid) from public,anon,authenticated;
grant execute on function public.jamals_observer_identity(uuid) to authenticated;
notify pgrst,'reload schema';

create or replace function public.jamals_live_pause_states(p_attempts uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(attempt_id,(new_scores->>'missing')::integer),'{}'::jsonb)
 from (
  select distinct on (a.attempt_id) a.attempt_id,a.action,a.new_scores
  from public.jamals_audit a
  where a.attempt_id=any(p_attempts) and a.action in ('DEVICES_DROPPED','DEVICES_READY')
    and public.jamals_observer_identity(a.attempt_id) is not null
  order by a.attempt_id,a.at desc,a.id desc
 ) latest where action='DEVICES_DROPPED'
$$;
revoke all on function public.jamals_live_pause_states(uuid[]) from public,anon,authenticated;
grant execute on function public.jamals_live_pause_states(uuid[]) to authenticated;
notify pgrst,'reload schema';
