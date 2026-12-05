-- New issuance uses readable numeric codes; existing letter codes remain valid because
-- claiming continues to hash and compare the submitted code without format restrictions.
create or replace function public.jamals_issue_named_codes(p_exam uuid,p_names text[])
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  exam public.jamals_exams%rowtype;
  student text;
  code text;
  alphabet constant text := '0123456789';
  random_bytes bytea;
  issued jsonb := '[]'::jsonb;
  inserted boolean;
begin
  if public.jamals_role() is distinct from 'Admin' then raise exception 'ADMIN_ONLY'; end if;
  if coalesce(cardinality(p_names),0) not between 1 and 100
    or exists(select 1 from unnest(p_names) n where n is null or char_length(btrim(n)) not between 1 and 100)
    or (select count(distinct lower(btrim(n))) from unnest(p_names) n) <> cardinality(p_names)
  then raise exception 'INVALID_NAMES'; end if;
  select * into exam from public.jamals_exams
    where id=p_exam and public.jamals_managed_exam(id) and enabled and archived_at is null;
  if not found then raise exception 'EXAM_UNAVAILABLE'; end if;
  for student in select btrim(n) from unnest(p_names) n order by lower(btrim(n)) loop
    perform pg_advisory_xact_lock(hashtextextended(lower(btrim(exam.group_name)) || chr(31) || lower(student),4));
    if exists(select 1 from public.jamals_rosters where banned
      and lower(btrim(group_name))=lower(btrim(exam.group_name)) and lower(btrim(student_name))=lower(student))
    then raise exception 'STUDENT_BANNED'; end if;
    inserted := false;
    for retry in 1..20 loop
      random_bytes := extensions.gen_random_bytes(8);
      select string_agg(substr(alphabet,1+get_byte(random_bytes,i)%length(alphabet),1),'' order by i)
        into code from generate_series(0,7) i;
      insert into public.jamals_codes(code_hash,exam_id,student_name)
        values(extensions.digest(code,'sha256'),exam.id,student) on conflict do nothing;
      if found then inserted := true; exit; end if;
    end loop;
    if not inserted then raise exception 'CODE_COLLISION'; end if;
    issued := issued || jsonb_build_array(jsonb_build_object('student_name',student,'code',code));
  end loop;
  insert into public.jamals_audit(actor,action,reason)
    values(auth.uid(),'CODE_GENERATED',cardinality(p_names)::text || ' numeric named codes for ' || exam.group_name);
  return issued;
end $function$;
