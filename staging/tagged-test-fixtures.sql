begin;
alter table public.jamals_groups add column staging_fixture boolean not null default false;
alter table public.jamals_rosters add column staging_test boolean not null default false;
alter table public.jamals_rosters add column staging_hidden_at timestamptz;
alter table public.jamals_leaderboard_batches add column staging_test boolean not null default false;
alter table public.jamals_leaderboard_batches add column staging_hidden_at timestamptz;

do $$
declare item record; ix integer; fixture_name text; fixture_group text; exam uuid; batch uuid; attempt uuid; fixture_hash bytea; score integer;
begin
 for item in select * from (values
   ('Bootcamp 1','Bootcamp'),('Bootcamp 2','Bootcamp'),('Bootcamp 3','Bootcamp'),
   ('Pre 1','Pre-SAT'),('Pre 2','Pre-SAT'),('Pre 3','Pre-SAT'),
   ('Advanced 1','Advanced'),('Advanced 2','Advanced'),('Advanced 3','Advanced'),('Advanced 4','Advanced'),
   ('Foundation-A','Bootcamp'),('Foundation-B','Bootcamp'),('Demo','Bootcamp')) v(group_name,track)
 loop
   fixture_group:='[TEST] '||item.group_name;
   insert into public.jamals_groups(name,track,staging_fixture) values(fixture_group,item.track,true)
   on conflict(lower(name)) do nothing;
   if not found then continue; end if;
   for ix in 1..3 loop
     fixture_name:=fixture_group||' - Test '||ix;
     insert into public.jamals_rosters(student_name,group_name,level,teacher_name,staging_test)
     select fixture_name,fixture_group,'Foundation','Unassigned',true
     where not exists(select 1 from public.jamals_rosters where group_name=fixture_group
       and lower(student_name)=lower(fixture_name));
   end loop;
 end loop;
 if exists(select 1 from public.jamals_groups where name='[TEST] Bootcamp 1' and staging_fixture)
   and not exists(select 1 from public.jamals_leaderboard_batches where staging_test) then
   insert into public.jamals_exams(title,level,exam_date,group_name,teacher,enabled)
     values('[TEST] Podium preview','Foundation',current_date,'[TEST] Bootcamp 1','Unassigned',false) returning id into exam;
   insert into public.jamals_leaderboard_batches(group_name,staging_test) values('[TEST] Bootcamp 1',true) returning id into batch;
   for ix in 1..5 loop
     fixture_name:='[TEST] Bootcamp 1 - Test '||ix;
     score:=(array[95,88,76,62,45])[ix];
     fixture_hash:=extensions.digest('staging-podium/'||exam::text||'/'||ix,'sha256');
     insert into public.jamals_codes(code_hash,exam_id,student_name,burned_at)
       values(fixture_hash,exam,fixture_name,clock_timestamp());
     insert into public.jamals_attempts(exam_id,student_name,code_label,token_hash)
       values(exam,fixture_name,'TEST',extensions.digest('staging-attempt/'||exam::text||'/'||ix,'sha256')) returning id into attempt;
     insert into public.jamals_leaderboard_members(code_hash,batch_id,student_name,attempt_id)
       values(fixture_hash,batch,fixture_name,attempt);
   end loop;
   for attempt,score in
     select a.id,(array[95,88,76,62,45])[right(a.student_name,1)::integer] from public.jamals_attempts a where a.exam_id=exam
   loop
     update public.jamals_attempts set status='submitted',submitted_at=clock_timestamp(),
       reading_pct=score,writing_pct=score,math_pct=score,result=case when score>=60 then 'PASS' else 'FAIL' end
       where id=attempt;
   end loop;
 end if;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.jamals_user_directory()'::regprocedure);
 d:=replace(d,$old$'banned',r.banned,'reason',r.ban_reason$old$,$new$'banned',r.banned,'reason',r.ban_reason,'group_name',r.group_name,'staging_test',r.staging_test$new$);
 d:=replace(d,$old$g.name=r.group_name and r.level='Foundation'$old$,$new$g.name=r.group_name and r.level='Foundation' and r.staging_hidden_at is null$new$);
 execute d;
 d:=pg_get_functiondef('public.jamals_staff_leaderboards()'::regprocedure);
 d:=replace(d,'from public.jamals_leaderboard_batches);','from public.jamals_leaderboard_batches where staging_hidden_at is null);');
 d:=replace(d,'public.jamals_leaderboard_data(id) order','(public.jamals_leaderboard_data(id)||jsonb_build_object(''staging_test'',staging_test)) order');
 execute d;
end $$;

create function public.jamals_remove_test_fixtures(p_kind text)
returns integer language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_kind='students' then
   update public.jamals_rosters set staging_hidden_at=clock_timestamp(),banned=true,ban_reason='Staging fixture removed'
   where staging_test and staging_hidden_at is null and group_name in
     (select name from public.jamals_groups where staging_fixture);
 elsif p_kind='attempts' then
   update public.jamals_leaderboard_batches set staging_hidden_at=clock_timestamp()
   where staging_test and staging_hidden_at is null and group_name in
     (select name from public.jamals_groups where staging_fixture);
 else raise exception 'Invalid fixture type'; end if;
 get diagnostics affected=row_count;
 insert into public.jamals_audit(actor,action,reason)
 values(auth.uid(),'STAGING_FIXTURES_REMOVED',p_kind||': '||affected);
 return affected;
end $$;

revoke all on function public.jamals_remove_test_fixtures(text) from public,anon,authenticated;
grant execute on function public.jamals_remove_test_fixtures(text) to authenticated;
notify pgrst,'reload schema';
commit;
