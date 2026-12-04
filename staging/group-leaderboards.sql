begin;

create table public.jamals_leaderboard_batches (
  id uuid primary key default gen_random_uuid(),
  group_name text not null,
  completed_at timestamptz,
  snapshot jsonb
);
create table public.jamals_leaderboard_members (
  code_hash bytea primary key references public.jamals_codes(code_hash),
  batch_id uuid not null references public.jamals_leaderboard_batches(id),
  student_name text not null,
  attempt_id uuid unique references public.jamals_attempts(id)
);
create index on public.jamals_leaderboard_members(batch_id);
alter table public.jamals_leaderboard_batches enable row level security;
alter table public.jamals_leaderboard_members enable row level security;
revoke all on public.jamals_leaderboard_batches, public.jamals_leaderboard_members from anon, authenticated, public;

-- Existing generated codes share an exam and issuance timestamp within a batch.
with pending as (
  select c.*, e.group_name, md5(c.exam_id::text || '/' ||
    extract(epoch from c.created_at)::text)::uuid as batch_id
  from public.jamals_codes c join public.jamals_exams e on e.id=c.exam_id
  where c.burned_at is null
), batches as (
  insert into public.jamals_leaderboard_batches(id,group_name)
  select distinct batch_id,group_name from pending returning id
)
insert into public.jamals_leaderboard_members(code_hash,batch_id,student_name)
select p.code_hash,p.batch_id,p.student_name from pending p join batches b on b.id=p.batch_id;

alter function public.jamals_generate_codes(uuid,integer) rename to jamals_generate_codes_before_groups;
alter function public.jamals_claim(text) rename to jamals_claim_before_groups;
revoke all on function public.jamals_generate_codes_before_groups(uuid,integer),
  public.jamals_claim_before_groups(text) from public, anon, authenticated;

create function public.jamals_generate_codes(p_exam uuid,p_count integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare codes jsonb; batch uuid;
begin
  codes := public.jamals_generate_codes_before_groups(p_exam,p_count);
  insert into public.jamals_leaderboard_batches(group_name)
    select group_name from public.jamals_exams where id=p_exam returning id into batch;
  insert into public.jamals_leaderboard_members(code_hash,batch_id,student_name)
    select extensions.digest(item->>'code','sha256'),batch,item->>'student_name'
    from jsonb_array_elements(codes) as items(item);
  return codes;
end;
$$;

create function public.jamals_claim(p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
  claimed := public.jamals_claim_before_groups(p_code);
  if claimed->>'ok'='true' then
    update public.jamals_leaderboard_members
    set attempt_id=(claimed->>'attempt_id')::uuid
    where code_hash=extensions.digest(upper(btrim(p_code)),'sha256');
  end if;
  return claimed;
end;
$$;

create function public.jamals_leaderboard_terminal(status text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(lower(status) in ('submitted','abandoned','failed','passed'),false)
$$;

create function public.jamals_freeze_leaderboard()
returns trigger language plpgsql security definer set search_path='' as $$
declare batch public.jamals_leaderboard_batches%rowtype; entries jsonb; completed timestamptz;
begin
  if not public.jamals_leaderboard_terminal(new.status) then return new; end if;
  select b.* into batch from public.jamals_leaderboard_batches b
    join public.jamals_leaderboard_members m on m.batch_id=b.id
    where m.attempt_id=new.id for update of b;
  if not found or batch.completed_at is not null then return new; end if;
  if exists (
    select 1 from public.jamals_leaderboard_members m
    left join public.jamals_attempts a on a.id=m.attempt_id
    where m.batch_id=batch.id and not public.jamals_leaderboard_terminal(a.status)
  ) then return new; end if;
  select jsonb_agg(to_jsonb(ranked) order by ranked.rank) into entries from (
    select row_number() over (order by total desc nulls last, finished_at, attempt_id) as rank, scores.*
    from (
      select a.id as attempt_id,m.student_name as name,batch.group_name,
        a.reading_pct as reading,a.writing_pct as writing,a.math_pct as math,
        round(((a.reading_pct+a.writing_pct)/2+a.math_pct)/2,2) as total,
        coalesce(a.result,case when a.status='passed' then 'PASS' else 'FAIL' end) as result,
        coalesce(a.submitted_at,case when a.id=new.id then clock_timestamp() else a.last_seen end,a.started_at) as finished_at
      from public.jamals_leaderboard_members m join public.jamals_attempts a on a.id=m.attempt_id
      where m.batch_id=batch.id
    ) scores
  ) ranked;
  completed := clock_timestamp();
  update public.jamals_leaderboard_batches set snapshot=entries,completed_at=completed where id=batch.id;
  insert into public.jamals_audit(at,action,attempt_id,reason,new_scores)
  values(completed,'group_completed',new.id,batch.group_name,
    jsonb_build_object('group',batch.group_name,'batch_id',batch.id,'completed_at',completed));
  return new;
end;
$$;
create trigger jamals_freeze_leaderboard after update of status on public.jamals_attempts
for each row when (old.status is distinct from new.status)
execute function public.jamals_freeze_leaderboard();

create function public.jamals_leaderboard_data(p_batch uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'batch_id',b.id,'group_name',b.group_name,'completed_at',b.completed_at,
    'total',count(m.code_hash),
    'finished',count(*) filter(where public.jamals_leaderboard_terminal(a.status)),
    'pending',coalesce(jsonb_agg(m.student_name order by m.student_name)
      filter(where not public.jamals_leaderboard_terminal(a.status)),'[]'::jsonb),
    'rows',b.snapshot)
  from public.jamals_leaderboard_batches b
  join public.jamals_leaderboard_members m on m.batch_id=b.id
  left join public.jamals_attempts a on a.id=m.attempt_id
  where b.id=p_batch group by b.id
$$;

create function public.jamals_student_leaderboard(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$
  select public.jamals_leaderboard_data(m.batch_id) || jsonb_build_object('own_attempt_id',a.id)
  from public.jamals_attempts a join public.jamals_leaderboard_members m on m.attempt_id=a.id
  where a.token_hash=extensions.digest(coalesce(p_token,''),'sha256')
    and public.jamals_leaderboard_terminal(a.status)
$$;

create function public.jamals_staff_leaderboards()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if coalesce(public.jamals_role(),'') not in ('Admin','Proctor','Teacher') then
    raise exception 'staff required';
  end if;
  return (select coalesce(jsonb_agg(public.jamals_leaderboard_data(id) order by group_name,id),'[]'::jsonb)
    from public.jamals_leaderboard_batches);
end;
$$;

revoke all on function public.jamals_generate_codes(uuid,integer), public.jamals_claim(text),
  public.jamals_leaderboard_terminal(text), public.jamals_freeze_leaderboard(),
  public.jamals_leaderboard_data(uuid), public.jamals_student_leaderboard(text),
  public.jamals_staff_leaderboards() from public, anon, authenticated;
grant execute on function public.jamals_claim(text),public.jamals_student_leaderboard(text) to anon,authenticated;
grant execute on function public.jamals_generate_codes(uuid,integer),public.jamals_staff_leaderboards() to authenticated;
notify pgrst, 'reload schema';
commit;
