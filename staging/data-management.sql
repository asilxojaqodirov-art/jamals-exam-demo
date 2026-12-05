begin;

create or replace function public.jamals_data_management(p_action text,p_kind text default null,p_ids uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  chosen uuid[]:=coalesce(p_ids,'{}'::uuid[]);
  protected_email constant text:='admin@jamals-exam.com';
begin
  if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
  if p_action='list' then
    if p_kind='students' then
      return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.student_name,'kind','Student',
        'group',r.group_name,'level',r.level,'protected',false) order by r.student_name,r.group_name),'[]'::jsonb)
        from public.jamals_rosters r);
    elsif p_kind='staff' then
      return (select coalesce(jsonb_agg(jsonb_build_object('id',s.user_id,'name',s.display_name,'kind',s.role,
        'email',u.email,'protected',(s.user_id=auth.uid() or lower(u.email)=protected_email)) order by s.display_name),'[]'::jsonb)
        from public.jamals_staff s join auth.users u on u.id=s.user_id);
    end if;
    raise exception 'Unknown data category';
  elsif p_action='delete_students' and p_kind='students' then
    if cardinality(chosen)=0 then raise exception 'Select at least one student'; end if;
    if exists(select 1 from unnest(chosen) x where not exists(select 1 from public.jamals_rosters r where r.id=x))
      then raise exception 'A selected student no longer exists; refresh and try again'; end if;
    delete from public.jamals_leaderboard_members lm using public.jamals_attempts a,public.jamals_rosters r,public.jamals_exams e
      where lm.attempt_id=a.id and a.exam_id=e.id and r.id=any(chosen)
       and lower(btrim(a.student_name))=lower(btrim(r.student_name))
       and lower(btrim(e.group_name))=lower(btrim(r.group_name)) and e.level=r.level;
    delete from public.jamals_leaderboard_members lm using public.jamals_codes c,public.jamals_exams e,public.jamals_rosters r
      where lm.code_hash=c.code_hash and c.exam_id=e.id and r.id=any(chosen)
       and lower(btrim(c.student_name))=lower(btrim(r.student_name))
       and lower(btrim(e.group_name))=lower(btrim(r.group_name)) and e.level=r.level;
    delete from public.jamals_codes c using public.jamals_exams e,public.jamals_rosters r
      where c.exam_id=e.id and r.id=any(chosen) and lower(btrim(c.student_name))=lower(btrim(r.student_name))
       and lower(btrim(e.group_name))=lower(btrim(r.group_name)) and e.level=r.level;
    delete from public.jamals_attempt_questions q using public.jamals_attempts a,public.jamals_exams e,public.jamals_rosters r
      where q.attempt_id=a.id and a.exam_id=e.id and r.id=any(chosen)
       and lower(btrim(a.student_name))=lower(btrim(r.student_name))
       and lower(btrim(e.group_name))=lower(btrim(r.group_name)) and e.level=r.level;
    delete from public.jamals_evidence v using public.jamals_attempts a,public.jamals_exams e,public.jamals_rosters r
      where v.attempt_id=a.id and a.exam_id=e.id and r.id=any(chosen)
       and lower(btrim(a.student_name))=lower(btrim(r.student_name))
       and lower(btrim(e.group_name))=lower(btrim(r.group_name)) and e.level=r.level;
    delete from public.jamals_attempts a using public.jamals_exams e,public.jamals_rosters r
      where a.exam_id=e.id and r.id=any(chosen) and lower(btrim(a.student_name))=lower(btrim(r.student_name))
       and lower(btrim(e.group_name))=lower(btrim(r.group_name)) and e.level=r.level;
    delete from public.jamals_rosters where id=any(chosen);
    insert into public.jamals_audit(actor,action,reason,new_scores)
      values(auth.uid(),'DATA_DELETE_STUDENTS','Admin-selected student roster entries',jsonb_build_object('ids',chosen));
    return jsonb_build_object('deleted_ids',chosen);
  elsif p_action='delete_staff' and p_kind='staff' then
    if cardinality(chosen)=0 then raise exception 'Select at least one staff account'; end if;
    if exists(select 1 from public.jamals_staff s join auth.users u on u.id=s.user_id
      where s.user_id=any(chosen) and (s.user_id=auth.uid() or lower(u.email)=protected_email))
      then raise exception 'The signed-in or protected Admin account cannot be deleted'; end if;
    if exists(select 1 from unnest(chosen) x where not exists(select 1 from public.jamals_staff s where s.user_id=x))
      then raise exception 'A selected staff account no longer exists; refresh and try again'; end if;
    delete from public.jamals_teacher_groups where teacher_id=any(chosen);
    delete from public.jamals_staff_groups where user_id=any(chosen);
    update public.jamals_groups set teacher_id=null where teacher_id=any(chosen);
    update public.jamals_exam_schedules set updated_by=null where updated_by=any(chosen);
    update public.jamals_accommodation_notes set updated_by=null where updated_by=any(chosen);
    update public.jamals_device_exemption_notes set updated_by=null where updated_by=any(chosen);
    update public.jamals_device_exception_requests set reviewed_by=null where reviewed_by=any(chosen);
    delete from public.jamals_staff where user_id=any(chosen);
    delete from auth.users where id=any(chosen) and id<>auth.uid()
      and lower(coalesce(email,''))<>protected_email;
    insert into public.jamals_audit(actor,action,reason,new_scores)
      values(auth.uid(),'DATA_DELETE_STAFF','Admin-selected staff accounts',jsonb_build_object('ids',chosen));
    return jsonb_build_object('deleted_ids',chosen);
  elsif p_action='clear_activity' then
    delete from public.jamals_leaderboard_members;
    delete from public.jamals_leaderboard_batches;
    delete from public.jamals_device_exception_requests;
    delete from public.jamals_attempt_questions;
    delete from public.jamals_attempt_accommodations;
    delete from public.jamals_evidence;
    delete from public.jamals_codes;
    delete from public.jamals_attempts;
    insert into public.jamals_audit(actor,action,reason) values(auth.uid(),'DATA_CLEAR_ACTIVITY','Admin cleared all exam activity');
    return jsonb_build_object('cleared','exam_activity');
  end if;
  raise exception 'Unknown data management action';
end $$;

revoke all on function public.jamals_data_management(text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.jamals_data_management(text,text,uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
