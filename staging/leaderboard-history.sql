begin;

-- A legacy claim burned its code and created its attempt at the same transaction timestamp.
-- Only use unambiguous pairs, and leave batches that have already frozen intact.
create temporary table leaderboard_history on commit drop as
with matches as (
  select c.code_hash,c.student_name,a.id as attempt_id,e.group_name,
    md5(c.exam_id::text || '/' || extract(epoch from c.created_at)::text)::uuid as batch_id,
    count(*) over(partition by c.code_hash) as code_matches,
    count(*) over(partition by a.id) as attempt_matches
  from public.jamals_codes c
  join public.jamals_exams e on e.id=c.exam_id
  join public.jamals_attempts a
    on a.exam_id=c.exam_id and a.student_name=c.student_name and a.started_at=c.burned_at
)
select code_hash,student_name,attempt_id,group_name,batch_id from matches m
where code_matches=1 and attempt_matches=1
  and not exists(select 1 from public.jamals_leaderboard_members x where x.code_hash=m.code_hash or x.attempt_id=m.attempt_id)
  and not exists(select 1 from public.jamals_leaderboard_batches b where b.id=m.batch_id and b.completed_at is not null);

insert into public.jamals_leaderboard_batches(id,group_name)
select distinct batch_id,group_name from leaderboard_history on conflict(id) do nothing;

insert into public.jamals_leaderboard_members(code_hash,batch_id,student_name,attempt_id)
select code_hash,batch_id,student_name,attempt_id from leaderboard_history;

-- Reuse the normal freeze transition for groups that had already finished before migration.
create or replace trigger jamals_freeze_leaderboard after update of status on public.jamals_attempts
for each row execute function public.jamals_freeze_leaderboard();

with ready as (
  select distinct on (m.batch_id) a.id
  from leaderboard_history m join public.jamals_attempts a on a.id=m.attempt_id
  where public.jamals_leaderboard_terminal(a.status)
  order by m.batch_id,coalesce(a.submitted_at,a.last_seen,a.started_at) desc,a.id
)
update public.jamals_attempts a set status=a.status from ready where a.id=ready.id;

create or replace trigger jamals_freeze_leaderboard after update of status on public.jamals_attempts
for each row when (old.status is distinct from new.status)
execute function public.jamals_freeze_leaderboard();

commit;
