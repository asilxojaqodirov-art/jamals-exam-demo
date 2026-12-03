-- Foundation attempts reuse the legacy section storage values eng1, eng2, math1.
-- Access to media state is scoped to the attempt token or an authenticated proctor.
create or replace function public.jamals_foundation_ready(p_attempt uuid)
returns boolean language sql security invoker set search_path='' as $$
  select coalesce((select action='DEVICES_READY' from public.jamals_audit
    where attempt_id=p_attempt and action in ('DEVICES_READY','DEVICES_DROPPED')
    order by at desc,id desc limit 1),false)
$$;
revoke all on function public.jamals_foundation_ready(uuid) from public,anon,authenticated;

create or replace function public.jamals_foundation_devices(p_token text,p_state text,p_missing integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype; previous public.jamals_audit%rowtype; permitted int; drops int;
begin
  select * into a from public.jamals_attempts
  where token_hash=extensions.digest(coalesce(p_token,''),'sha256') for update;
  if not found or not (a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid)) then raise exception 'invalid session'; end if;
  select coalesce((select (new_scores->>'mask')::int from public.jamals_audit
    where attempt_id=a.id and action='DEVICE_EXCEPTION_APPROVED' order by at desc,id desc limit 1),0) into permitted;
  if p_state='status' or a.status<>'in_progress' then
    return jsonb_build_object('exception',permitted,'status',a.status,'result',a.result);
  end if;
  if p_missing is null or p_missing not between 0 and 7 then raise exception 'invalid devices'; end if;
  select * into previous from public.jamals_audit where attempt_id=a.id
    and action in ('DEVICES_READY','DEVICES_DROPPED') order by at desc,id desc limit 1;
  if p_state='ready' then
    if (p_missing & ~permitted) <> 0 then raise exception 'devices required'; end if;
    if previous.action is distinct from 'DEVICES_READY' then
      update public.jamals_attempts set module_started_at=case when previous.action is null
        then clock_timestamp() else module_started_at + (clock_timestamp()-previous.at) end,
        last_seen=clock_timestamp() where id=a.id returning * into a;
      insert into public.jamals_audit(at,action,attempt_id,reason,new_scores)
        values(clock_timestamp(),'DEVICES_READY',a.id,'Required devices checked',jsonb_build_object('missing',p_missing));
    end if;
  elsif p_state='drop' then
    if (p_missing & ~permitted) = 0 then raise exception 'no required device dropped'; end if;
    if previous.action='DEVICES_READY' then
      insert into public.jamals_audit(at,action,attempt_id,reason,new_scores)
        values(clock_timestamp(),'DEVICES_DROPPED',a.id,'A required device disconnected',jsonb_build_object('missing',p_missing));
      select count(*) into drops from public.jamals_audit where attempt_id=a.id and action='DEVICES_DROPPED';
      if drops>=3 then
        update public.jamals_attempts set status='submitted',result='FAIL',submitted_at=clock_timestamp()
          where id=a.id returning * into a;
        insert into public.jamals_audit(actor,action,attempt_id,reason,new_result)
          values(null,'DEVICE_AUTO_SUBMIT',a.id,'Three device disconnects','FAIL');
      end if;
    end if;
  else raise exception 'invalid device state';
  end if;
  return jsonb_build_object('status',a.status,'result',a.result,'exception',permitted,'module_started_at',a.module_started_at);
end
$$;

create or replace function public.jamals_foundation_exception(p_attempt uuid,p_missing integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype;
begin
  if coalesce(public.jamals_role(),'') not in ('Admin','Proctor') then raise exception 'proctor required'; end if;
  if p_missing is null or p_missing not between 1 and 7 or nullif(btrim(p_reason),'') is null then raise exception 'reason and devices required'; end if;
  select * into a from public.jamals_attempts where id=p_attempt and status='in_progress' for update;
  if not found or not (a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid)) then raise exception 'invalid attempt'; end if;
  insert into public.jamals_audit(at,actor,action,attempt_id,reason,new_scores)
    values(clock_timestamp(),auth.uid(),'DEVICE_EXCEPTION_APPROVED',a.id,btrim(p_reason),jsonb_build_object('mask',p_missing));
end
$$;

create or replace function public.jamals_foundation_demo(p_token text,p_complete boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype;
begin
  select * into a from public.jamals_attempts where exam_id='db033254-344c-4d74-9f67-8c981fa24c06'::uuid
    and token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update;
  if not found or not public.jamals_foundation_ready(a.id) then raise exception 'invalid demo session'; end if;
  if p_complete is true then
    update public.jamals_attempts set status='submitted',submitted_at=clock_timestamp() where id=a.id;
    insert into public.jamals_audit(action,attempt_id,reason)
      values('DEMO_COMPLETED',a.id,'Six-question manager demo');
    return jsonb_build_object('result','Demo complete');
  end if;
  return (select jsonb_agg(jsonb_build_object('id',q.id,'module',aq.module,'position',aq.position,
    'prompt',q.prompt,'passage',q.passage,'options',q.options) order by aq.module,aq.position)
    from public.jamals_attempt_questions aq join public.jamals_questions q on q.id=aq.question_id
    where aq.attempt_id=a.id);
end
$$;

create or replace function public.jamals_foundation_evidence(p_token text,p_kind text,p_image text)
returns void language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype;
begin
  if p_kind is null or p_kind not in ('selfie','screen') or p_image is null or length(p_image)>200000 or
    p_image !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' then raise exception 'invalid evidence'; end if;
  select * into a from public.jamals_attempts where exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid)
    and token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update;
  if not found or not public.jamals_foundation_ready(a.id) then raise exception 'invalid session'; end if;
  if p_kind='selfie' then
    insert into public.jamals_evidence(attempt_id,selfie_data,selfie_flag,updated_at)
      values(a.id,p_image,'FACE_CHECK_UNAVAILABLE',clock_timestamp()) on conflict(attempt_id)
      do update set selfie_data=excluded.selfie_data,selfie_flag=excluded.selfie_flag,updated_at=excluded.updated_at;
  else
    insert into public.jamals_evidence(attempt_id,snapshot_data,updated_at)
      values(a.id,p_image,clock_timestamp()) on conflict(attempt_id)
      do update set snapshot_data=excluded.snapshot_data,updated_at=excluded.updated_at;
  end if;
end
$$;

revoke all on function public.jamals_foundation_devices(text,text,integer),public.jamals_foundation_demo(text,boolean),public.jamals_foundation_evidence(text,text,text),public.jamals_foundation_exception(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.jamals_foundation_devices(text,text,integer),public.jamals_foundation_demo(text,boolean),public.jamals_foundation_evidence(text,text,text) to anon,authenticated;
grant execute on function public.jamals_foundation_exception(uuid,integer,text) to authenticated;

CREATE OR REPLACE FUNCTION public.jamals_claim(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ declare c public.jamals_codes%rowtype; e public.jamals_exams%rowtype; a public.jamals_attempts%rowtype; secret text; m text; v_ip_hash text; ip text; headers jsonb; failed integer; v_code_hash bytea; begin headers:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb; ip:=split_part(coalesce(headers->>'cf-connecting-ip',headers->>'x-real-ip',headers->>'x-forwarded-for','unknown'),',',1); v_ip_hash:=encode(extensions.digest(coalesce('uid:'||auth.uid()::text,'ip:'||ip),'sha256'),'hex'); v_code_hash:=extensions.digest(upper(btrim(coalesce(p_code,''))),'sha256'); perform pg_advisory_xact_lock(hashtext(v_ip_hash)); select count(*) into failed from public.jamals_failed_code_attempts f where f.ip_hash=v_ip_hash and f.attempted_at>now()-interval '1 minute'; if failed>=50 then return jsonb_build_object('ok',false,'error','RATE_LIMITED','retry_after',60); end if; select count(*) into failed from public.jamals_failed_code_attempts f where f.ip_hash=v_ip_hash and f.code_hash=v_code_hash and f.attempted_at>now()-interval '1 minute'; if failed>=10 then return jsonb_build_object('ok',false,'error','RATE_LIMITED','retry_after',60); end if; if p_code is null or upper(btrim(p_code)) !~ '^[A-HJ-NP-Z2-9]{8}$' then insert into public.jamals_failed_code_attempts(ip_hash,code_hash) values(v_ip_hash,v_code_hash); return jsonb_build_object('ok',false,'error','CODE_NOT_FOUND'); end if; select * into c from public.jamals_codes where code_hash=v_code_hash for update; if not found then insert into public.jamals_failed_code_attempts(ip_hash,code_hash) values(v_ip_hash,v_code_hash); return jsonb_build_object('ok',false,'error','CODE_NOT_FOUND'); end if; if c.burned_at is not null then return jsonb_build_object('ok',false,'error','CODE_ALREADY_USED'); end if; select * into e from public.jamals_exams where id=c.exam_id and enabled and exam_date=(now() at time zone 'Asia/Tashkent')::date; if not found then raise exception 'exam unavailable'; end if; delete from public.jamals_failed_code_attempts f where f.ip_hash=v_ip_hash and f.attempted_at<now()-interval '1 minute'; update public.jamals_codes set burned_at=now() where code_hash=c.code_hash; secret:=encode(extensions.gen_random_bytes(32),'hex'); insert into public.jamals_attempts(exam_id,student_name,code_label,token_hash) values(e.id,c.student_name,right(p_code,5),extensions.digest(secret,'sha256')) returning * into a; if e.id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid) then
  insert into public.jamals_attempt_questions(attempt_id,module,position,question_id,option_order)
  select a.id, q.module, q.pos, q.id, array[0,1,2,3] from (
    select id,module,(row_number() over(partition by module order by id)-1)::int as pos
    from public.jamals_questions where exam_id='db033254-344c-4d74-9f67-8c981fa24c30'::uuid
  ) q where q.pos < case when e.id='db033254-344c-4d74-9f67-8c981fa24c06'::uuid then 2 else 30 end;
  if (select count(*) from public.jamals_attempt_questions where attempt_id=a.id) <>
     (case when e.id='db033254-344c-4d74-9f67-8c981fa24c06'::uuid then 6 else 90 end)
  then raise exception 'incomplete exam'; end if;
else
  foreach m in array array['eng1','eng2','math1','math2'] loop insert into public.jamals_attempt_questions(attempt_id,module,position,question_id,option_order) select a.id,m,row_number() over(order by s.sortkey)::integer-1,s.id,(select array_agg(n order by random()) from generate_series(0,3)n) from (select id,random() sortkey from public.jamals_questions where exam_id=e.id and module=m)s; end loop; if exists(select 1 from (values('eng1'),('eng2'),('math1'),('math2')) required(m) where not exists(select 1 from public.jamals_attempt_questions where attempt_id=a.id and module=required.m)) then raise exception 'incomplete exam'; end if;
end if;
return jsonb_build_object('ok',true,'attempt_id',a.id,'token',secret,'name',a.student_name,'code',a.code_label,'group',e.group_name,'level',e.level,'exam',e.title,'date',e.exam_date,'teacher',e.teacher,'module','eng1','foundation',e.id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid),'demo',e.id='db033254-344c-4d74-9f67-8c981fa24c06'::uuid,'module_started_at',a.module_started_at); end $function$;

CREATE OR REPLACE FUNCTION public.jamals_advance(p_token text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ declare a public.jamals_attempts%rowtype; next_module text; duration interval; begin select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update; if not found then raise exception 'invalid session'; end if; if a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid) and not public.jamals_foundation_ready(a.id) then raise exception 'devices required'; end if; if a.exam_id='db033254-344c-4d74-9f67-8c981fa24c06'::uuid then raise exception 'demo has no timed advance'; end if; duration:=case a.module when 'eng1' then interval '32 minutes' when 'eng2' then interval '32 minutes' when 'break' then interval '10 minutes' else interval '35 minutes' end; if now()<a.module_started_at+duration then raise exception 'module timer not finished'; end if; next_module:=case a.module when 'eng1' then 'eng2' when 'eng2' then 'break' when 'break' then 'math1' when 'math1' then case when a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid) then null else 'math2' end else null end; if next_module is null then raise exception 'submit exam'; end if; update public.jamals_attempts set module=next_module,module_started_at=now() where id=a.id; return next_module; end $function$;

CREATE OR REPLACE FUNCTION public.jamals_submit(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ declare a public.jamals_attempts%rowtype; r numeric; w numeric; m numeric; en numeric; verdict text; begin select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update; if not found or a.module<>(case when a.exam_id='db033254-344c-4d74-9f67-8c981fa24c30'::uuid then 'math1' else 'math2' end) or now()<a.module_started_at+interval '35 minutes' then raise exception 'invalid submission'; end if; if a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid) and not public.jamals_foundation_ready(a.id) then raise exception 'devices required'; end if; select 100::numeric*count(*) filter(where aq.selected is not null and aq.option_order[aq.selected+1]=q.correct_index)/nullif(count(*),0) into r from public.jamals_attempt_questions aq join public.jamals_questions q on q.id=aq.question_id where aq.attempt_id=a.id and q.section='Reading'; select 100::numeric*count(*) filter(where aq.selected is not null and aq.option_order[aq.selected+1]=q.correct_index)/nullif(count(*),0) into w from public.jamals_attempt_questions aq join public.jamals_questions q on q.id=aq.question_id where aq.attempt_id=a.id and q.section='Writing'; select 100::numeric*count(*) filter(where aq.selected is not null and aq.option_order[aq.selected+1]=q.correct_index)/nullif(count(*),0) into m from public.jamals_attempt_questions aq join public.jamals_questions q on q.id=aq.question_id where aq.attempt_id=a.id and q.section='Math'; en:=(coalesce(r,0)+coalesce(w,0))/2; verdict:=case when a.warnings>=3 then 'FAIL' when en>=60 and coalesce(m,0)>=60 then 'PASS' when (en>=58 and en<60 and coalesce(m,0)>=60) or (coalesce(m,0)>=58 and m<60 and en>=60) then 'BORDERLINE' else 'FAIL' end; update public.jamals_attempts set submitted_at=now(),status='submitted',reading_pct=r,writing_pct=w,math_pct=m,result=verdict where id=a.id; return jsonb_build_object('result',verdict,'reading',r,'writing',w,'math',m,'english',en,'total',(en+coalesce(m,0))/2); end $function$;

CREATE OR REPLACE FUNCTION public.jamals_question(p_token text, p_position integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ declare a public.jamals_attempts%rowtype; q public.jamals_questions%rowtype; qid uuid; o integer[]; cnt integer; chosen integer; begin select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress'; if not found or a.module='break' then raise exception 'invalid session'; end if; if a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid) and not public.jamals_foundation_ready(a.id) then raise exception 'devices required'; end if; select question_id,option_order,selected into qid,o,chosen from public.jamals_attempt_questions where attempt_id=a.id and module=a.module and position=p_position; if not found then raise exception 'invalid position'; end if; select * into q from public.jamals_questions where id=qid; select count(*) into cnt from public.jamals_attempt_questions where attempt_id=a.id and module=a.module; return jsonb_build_object('id',q.id,'module',a.module,'position',p_position,'count',cnt,'section',q.section,'prompt',q.prompt,'passage',q.passage,'selected',chosen,'options',jsonb_build_array(q.options->o[1],q.options->o[2],q.options->o[3],q.options->o[4])); end $function$;

CREATE OR REPLACE FUNCTION public.jamals_answer(p_token text, p_position integer, p_selected integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ declare a public.jamals_attempts%rowtype; begin select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256') and status='in_progress' for update; if not found or a.module='break' or p_selected not between 0 and 3 then raise exception 'invalid answer'; end if; if a.exam_id in ('db033254-344c-4d74-9f67-8c981fa24c30'::uuid,'db033254-344c-4d74-9f67-8c981fa24c06'::uuid) and not public.jamals_foundation_ready(a.id) then raise exception 'devices required'; end if; update public.jamals_attempt_questions set selected=p_selected where attempt_id=a.id and module=a.module and position=p_position; if not found then raise exception 'invalid position'; end if; update public.jamals_attempts set last_seen=now() where id=a.id; end $function$;
