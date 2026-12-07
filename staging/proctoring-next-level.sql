-- Staging-only. Soft proctoring events (fullscreen, copy/paste, right-click,
-- microphone level, network drops). These are informational audit rows only:
-- they never pause, warn-count, grade or abandon an attempt, and jamals_guard
-- (face / tab-switch / recorder pause rules) is left unchanged.
-- The student client calls this best-effort; before this migration is applied
-- the calls fail silently and the exam is unaffected.
begin;
create or replace function public.jamals_proctor_log(p_token text,p_kind text,p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare a public.jamals_attempts%rowtype; recent integer;
begin
 select * into a from public.jamals_attempts where token_hash=extensions.digest(coalesce(p_token,''),'sha256');
 if not found then raise exception 'Invalid session'; end if;
 if a.status<>'in_progress' then return; end if;
 if p_kind is null or p_kind not in ('FULLSCREEN_EXIT','FULLSCREEN_WARNING','COPY_PASTE_BLOCKED','RIGHT_CLICK_BLOCKED',
   'NETWORK_DROP','MIC_SILENT','MIC_RESTORED') then raise exception 'Invalid proctor event'; end if;
 if p_detail is not null and (jsonb_typeof(p_detail)<>'object' or pg_column_size(p_detail)>1024) then raise exception 'Invalid proctor detail'; end if;
 -- Rate limit: at most 30 soft events per attempt per minute.
 select count(*) into recent from public.jamals_audit
  where attempt_id=a.id and action='PROCTOR_EVENT' and at>clock_timestamp()-interval '1 minute';
 if recent>=30 then return; end if;
 insert into public.jamals_audit(action,attempt_id,reason,new_scores)
  values('PROCTOR_EVENT',a.id,p_kind,coalesce(p_detail,'{}'::jsonb)-'exam_id');
end $$;
revoke all on function public.jamals_proctor_log(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.jamals_proctor_log(text,text,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
commit;
