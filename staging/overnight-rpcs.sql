alter table public.jamals_rosters add column if not exists banned boolean not null default false;
alter table public.jamals_rosters add column if not exists ban_reason text;
create or replace function public.jamals_set_ban(p_roster uuid,p_banned boolean,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare s public.jamals_rosters%rowtype;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'ADMIN_ONLY'; end if;
 if p_banned is null or nullif(btrim(p_reason),'') is null then raise exception 'REASON_REQUIRED'; end if;
 select * into s from public.jamals_rosters where id=p_roster;
 if not found then raise exception 'Unknown roster entry'; end if;
 perform pg_advisory_xact_lock(hashtextextended(lower(btrim(s.group_name)) || chr(31) || lower(btrim(s.student_name)), 4));
 update public.jamals_rosters set banned=p_banned,ban_reason=case when p_banned then btrim(p_reason) end
 where lower(btrim(group_name))=lower(btrim(s.group_name)) and lower(btrim(student_name))=lower(btrim(s.student_name)) and banned is distinct from p_banned;
 if found then insert into public.jamals_audit(actor,action,reason,new_scores) values(auth.uid(),case when p_banned then 'STUDENT_BANNED' else 'STUDENT_UNBANNED' end,btrim(p_reason),jsonb_build_object('roster_id',s.id,'name',s.student_name,'group',s.group_name)); end if;
end $$;
revoke all on function public.jamals_set_ban(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.jamals_set_ban(uuid,boolean,text) to authenticated;
CREATE OR REPLACE FUNCTION public.jamals_override(p_attempt uuid, p_decision text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.jamals_attempts%rowtype; en numeric; snapshot jsonb;
begin
 if (select public.jamals_role()) is distinct from 'Admin' then raise exception 'ADMIN_ONLY'; end if;
 if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'REASON_REQUIRED'; end if;
 if p_decision is distinct from 'PASS' then raise exception 'Not eligible for override'; end if;
 select * into a from public.jamals_attempts where id=p_attempt for update;
 en:=(a.reading_pct+a.writing_pct)/2;
 if not found or a.status<>'submitted' or a.result is distinct from 'BORDERLINE' or a.warnings>=3 or a.reading_pct is null or a.writing_pct is null or a.math_pct is null or not ((en>=58 and en<60 and a.math_pct>=60) or (a.math_pct>=58 and a.math_pct<60 and en>=60)) then raise exception 'Not eligible for override'; end if;
 snapshot:=jsonb_build_object('reading',a.reading_pct,'writing',a.writing_pct,'english',en,'math',a.math_pct);
 update public.jamals_attempts set result='PASS' where id=a.id;
 insert into public.jamals_audit(actor,action,attempt_id,reason,old_result,new_result,old_scores,new_scores) values(auth.uid(),'override:PASS',a.id,btrim(p_reason),a.result,'PASS',snapshot,snapshot);
end $function$;
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('public.jamals_claim(text)'::regprocedure);
  if strpos(definition,'STUDENT_BANNED')=0 then
    if strpos(definition,'delete from public.jamals_failed_code_attempts')=0 then raise exception 'Unexpected claim implementation'; end if;
    execute replace(definition,'delete from public.jamals_failed_code_attempts',$patch$
      perform pg_advisory_xact_lock(hashtextextended(lower(btrim(e.group_name)) || chr(31) || lower(btrim(c.student_name)),4));
      if exists(select 1 from public.jamals_rosters where banned and lower(btrim(group_name))=lower(btrim(e.group_name))
        and lower(btrim(student_name))=lower(btrim(c.student_name))) then
        return jsonb_build_object('ok',false,'error','STUDENT_BANNED');
      end if;
      delete from public.jamals_failed_code_attempts$patch$);
  end if;
end $migration$;
update public.jamals_exams set exam_date='2026-12-04'
where id in ('db033254-344c-4d74-9f67-8c981fa24c30','db033254-344c-4d74-9f67-8c981fa24c06') and exam_date<'2026-12-04';
