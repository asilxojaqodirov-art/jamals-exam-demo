begin;
-- Add the two requested Foundation banks without renaming or repurposing existing banks.
do $$
declare bank uuid; source uuid; slot text;
begin
 for slot in select unnest(array['Midterm','Final']) loop
  if not exists(select 1 from public.jamals_exam_catalog c join public.jamals_exams e on e.id=c.exam_id
   where c.removed_at is null and e.title='Foundation '||slot) then
   insert into public.jamals_exams(title,level,exam_date,group_name,teacher)
    values('Foundation '||slot,'Foundation',current_date,'Question bank','Unassigned') returning id into bank;
   insert into public.jamals_custom_exam_banks(exam_id,track,sitting) values(bank,'Foundation',slot);
   if slot='Midterm' then
    select e.id into strict source from public.jamals_groups g join public.jamals_exams e on e.id=g.midterm_id
     where g.name='Demo' and e.title='Foundation Midterm · 90 questions';
    insert into public.jamals_questions(exam_id,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link)
     select bank,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link
      from public.jamals_questions where exam_id=source and retired_at is null;
   end if;
  end if;
 end loop;
end $$;
-- Scheduling can precede authoring, but issuing codes still requires a complete bank.
do $$
declare d text; revised text;
begin
 d:=pg_get_functiondef('public.jamals_issue_attendance(uuid,uuid[])'::regprocedure);
 revised:=replace(d,'select array_agg(student_name order by student_name)',
 $r$if exists(select 1 from unnest(array['Reading','Writing','Math']) section_name
    where (select count(*) from public.jamals_questions q where q.exam_id=coalesce(e.question_bank_id,e.id)
     and q.retired_at is null and q.section=section_name)<30)
 then raise exception 'Bank needs 30 questions in each section'; end if;
 select array_agg(student_name order by student_name)$r$);
 if revised=d then raise exception 'Unexpected issue attendance'; end if;
 execute revised;
end $$;
notify pgrst,'reload schema';
commit;
