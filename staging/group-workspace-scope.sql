begin;
create or replace function public.jamals_group_catalog()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare access text:=public.jamals_role();
begin
 if coalesce(access,'') not in ('Admin','Proctor','Teacher') then raise exception 'Staff required'; end if;
 return jsonb_build_object(
   'groups',(select coalesce(jsonb_agg(to_jsonb(g) order by g.name),'[]'::jsonb)
     from public.jamals_groups g where access<>'Teacher' or g.teacher_id=auth.uid()
       or exists(select 1 from public.jamals_teacher_groups t where t.group_id=g.id and t.teacher_id=auth.uid())),
   'teachers',(select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',display_name) order by display_name),'[]'::jsonb)
     from public.jamals_staff where role='Teacher' and not banned and (access<>'Teacher' or user_id=auth.uid())));
end $$;

create function public.jamals_import_exam_questions(p_exam uuid,p_questions jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare question jsonb;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) not between 1 and 200
 then raise exception 'Import 1 to 200 questions'; end if;
 for question in select value from jsonb_array_elements(p_questions) loop
   if jsonb_typeof(question) is distinct from 'object' or question ? 'id' then raise exception 'Invalid question in import'; end if;
   perform public.jamals_exam_manager('save_question',p_exam,question);
 end loop;
 return jsonb_array_length(p_questions);
end $$;
revoke all on function public.jamals_import_exam_questions(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.jamals_import_exam_questions(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
