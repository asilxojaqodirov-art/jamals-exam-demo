begin;
alter table public.jamals_exams add column question_bank_id uuid references public.jamals_exam_banks(exam_id);
do $$
declare definition text; updated text;
begin
 definition:=pg_get_functiondef('public.jamals_schedule_bank(uuid,text,date)'::regprocedure);
 updated:=replace(definition,'group_name,teacher,enabled)','group_name,teacher,enabled,question_bank_id)');
 updated:=replace(updated,$old$coalesce(assigned_teacher,'Unassigned'),true)$old$,$new$coalesce(assigned_teacher,'Unassigned'),true,bank)$new$);
 updated:=regexp_replace(updated,$old$ insert into public\.jamals_questions\(exam_id,module,section,prompt,passage,options,correct_index,explanation,source_file,source_link\)[\s\S]+?q where pos<=30;\n$old$,'');
 if updated=definition or strpos(updated,'insert into public.jamals_questions')>0 or strpos(updated,'true,bank)')=0 then
  raise exception 'Unexpected scheduling logic';
 end if;
 execute updated;
 definition:=pg_get_functiondef('public.jamals_claim_before_groups(text)'::regprocedure);
 updated:=replace(definition,'from public.jamals_questions where exam_id=e.id',
  'from public.jamals_questions where exam_id=coalesce(e.question_bank_id,e.id)');
 if updated=definition then raise exception 'Unexpected claim bank selection'; end if;
 execute updated;
end $$;
commit;
