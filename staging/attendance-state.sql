create function public.jamals_attendance_state(p_exam uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(public.jamals_role(),'') not in ('Admin','Proctor') and not (
   public.jamals_role() is not distinct from 'Teacher' and exists(
     select 1 from public.jamals_groups g where p_exam in (g.midterm_id,g.final_id)
       and (g.teacher_id=auth.uid() or exists(select 1 from public.jamals_teacher_groups t
         where t.group_id=g.id and t.teacher_id=auth.uid()))
   )
 ) then raise exception 'Staff required'; end if;
 return (select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
   from public.jamals_rosters r join public.jamals_exams e on e.group_name=r.group_name and e.level=r.level
   join public.jamals_attempts a on a.exam_id=e.id and lower(btrim(r.student_name))=lower(btrim(a.student_name))
   where e.id=p_exam and public.jamals_managed_exam(e.id));
end $$;
revoke all on function public.jamals_attendance_state(uuid) from public,anon,authenticated;
grant execute on function public.jamals_attendance_state(uuid) to authenticated;
notify pgrst,'reload schema';
