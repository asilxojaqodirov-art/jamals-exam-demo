begin;
do $migration$
declare definition text; updated text;
begin
 definition:=pg_get_functiondef('public.jamals_claim_before_groups(text)'::regprocedure);
 updated:=replace(definition,$old$
  select a.id, q.module, q.pos, q.id, array[0,1,2,3] from (
    select id,module,(row_number() over(partition by module order by id)-1)::int as pos
    from public.jamals_questions where exam_id=e.id
  ) q where q.pos < 30;
$old$,$new$
  with pool as (
    select id,module,row_number() over(partition by module order by id) as bank_position
    from public.jamals_questions where exam_id=e.id
  )
  select a.id,q.module,
    (row_number() over(partition by q.module order by md5(a.id::text||'/question/'||q.id::text),q.id)-1)::int,
    q.id,array(select i from generate_series(0,3) i
      order by md5(a.id::text||'/option/'||q.id::text||'/'||i::text),i)
  from pool q where q.bank_position<=30;
  insert into public.jamals_audit(attempt_id,action,reason,new_scores)
  values(a.id,'QUESTION_ORDER_ASSIGNED','Attempt order and options seeded',
    jsonb_build_object('seed',a.id,'algorithm','md5-order-v1'));
$new$);
 if updated=definition then raise exception 'Unexpected claim question assignment'; end if;
 execute updated;
end
$migration$;
commit;
