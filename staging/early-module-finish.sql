-- Allow students to move forward as soon as a module is fully answered.
-- Module sequence remains server-enforced: Reading -> Writing -> Break -> Math.
do $migration$
declare
  definition text;
  updated text;
begin
  definition := pg_get_functiondef('public.jamals_advance(text)'::regprocedure);
  updated := replace(definition,
    'duration:=case a.module when ''eng1'' then interval ''32 minutes'' when ''eng2'' then interval ''32 minutes'' when ''break'' then interval ''10 minutes'' else interval ''35 minutes'' end; if now()<a.module_started_at+duration then raise exception ''module timer not finished''; end if;',
    'if a.module<>''break'' and exists(select 1 from public.jamals_attempt_questions aq where aq.attempt_id=a.id and aq.module=a.module and aq.selected is null) then raise exception ''answer all questions before continuing''; end if;');
  if updated=definition then raise exception 'Could not safely update jamals_advance'; end if;
  execute updated;

  definition := pg_get_functiondef('public.jamals_submit(text)'::regprocedure);
  updated := replace(definition,
    'if not found or a.module<>''math1'' or now()<a.module_started_at+interval ''35 minutes'' then raise exception ''invalid submission''; end if;',
    'if not found or a.module<>''math1'' then raise exception ''invalid submission''; end if;');
  if updated=definition then raise exception 'Could not safely remove submit timer'; end if;
  updated := replace(updated,
    'if public.jamals_managed_exam(a.exam_id) and not public.jamals_foundation_ready(a.id) then raise exception ''devices required''; end if;',
    'if public.jamals_managed_exam(a.exam_id) and not public.jamals_foundation_ready(a.id) then raise exception ''devices required''; end if; if exists(select 1 from public.jamals_attempt_questions aq where aq.attempt_id=a.id and aq.module=''math1'' and aq.selected is null) then raise exception ''answer all questions before submitting''; end if;');
  if updated=definition then raise exception 'Could not safely add submission completion check'; end if;
  execute updated;
end
$migration$;
