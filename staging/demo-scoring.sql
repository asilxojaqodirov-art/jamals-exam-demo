create or replace function public.jamals_foundation_demo_score(p_token text,p_choices integer[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype; r numeric; w numeric; m numeric; en numeric; verdict text;
begin
 select * into a from public.jamals_attempts where exam_id='db033254-344c-4d74-9f67-8c981fa24c06'
 and token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update;
 if not found or not public.jamals_foundation_ready(a.id) or cardinality(p_choices) is distinct from 6
 or exists(select 1 from unnest(p_choices) c where c not between -1 and 3) then raise exception 'invalid demo session'; end if;
 update public.jamals_attempt_questions set selected=nullif(p_choices[1+position+case module when 'eng1' then 0 when 'eng2' then 2 else 4 end],-1)
 where attempt_id=a.id;
 select 50*count(*) filter(where q.section='Reading' and aq.selected=q.correct_index),
        50*count(*) filter(where q.section='Writing' and aq.selected=q.correct_index),
        50*count(*) filter(where q.section='Math' and aq.selected=q.correct_index)
 into r,w,m from public.jamals_attempt_questions aq join public.jamals_questions q on q.id=aq.question_id where aq.attempt_id=a.id;
 en:=(r+w)/2;
 verdict:=case when en>=60 and m>=60 then 'PASS' else 'FAIL' end;
 update public.jamals_attempts set status='submitted',submitted_at=clock_timestamp(),result=verdict,
 reading_pct=r,writing_pct=w,math_pct=m where id=a.id;
 insert into public.jamals_audit(action,attempt_id,reason,new_result)
 values('DEMO_COMPLETED',a.id,'Six-question manager demo',verdict);
 return jsonb_build_object('result',verdict,'reading',r,'writing',w,'english',en,'math',m);
end $$;
revoke all on function public.jamals_foundation_demo_score(text,integer[]) from public,anon,authenticated;
grant execute on function public.jamals_foundation_demo_score(text,integer[]) to anon,authenticated;
