create function public.jamals_attendance_state(p_exam uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(public.jamals_role(),'') not in ('Admin','Proctor','Teacher') then raise exception 'Staff required'; end if;
 return (select coalesce(jsonb_agg(distinct r.id),'[]'::jsonb)
   from public.jamals_rosters r join public.jamals_exams e on e.group_name=r.group_name and e.level=r.level
   join public.jamals_attempts a on a.exam_id=e.id and lower(btrim(r.student_name))=lower(btrim(a.student_name))
   where e.id=p_exam and public.jamals_managed_exam(e.id));
end $$;
revoke all on function public.jamals_attendance_state(uuid) from public,anon,authenticated;
grant execute on function public.jamals_attendance_state(uuid) to authenticated;
notify pgrst,'reload schema';
