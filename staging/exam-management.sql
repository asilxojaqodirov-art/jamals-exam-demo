begin;
create table public.jamals_custom_exam_banks (
 exam_id uuid primary key references public.jamals_exams(id),
 track text not null check(track in ('Foundation','Bootcamp','Pre-SAT','Advanced')),
 sitting text not null check(sitting in ('Midterm','Final'))
);
alter table public.jamals_custom_exam_banks enable row level security;
alter table public.jamals_exam_banks add column removed_at timestamptz;
alter table public.jamals_custom_exam_banks add column removed_at timestamptz;
create view public.jamals_exam_catalog as
 select exam_id,track,sitting,removed_at from public.jamals_exam_banks
 union all
 select exam_id,track,sitting,removed_at from public.jamals_custom_exam_banks;
revoke all on public.jamals_custom_exam_banks,public.jamals_exam_catalog from public,anon,authenticated;
alter table public.jamals_exams add column catalog_scheduled boolean not null default false;
alter table public.jamals_questions add column retired_at timestamptz;

create function public.jamals_exam_manager(p_action text default 'list',p_id uuid default null,p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare bank public.jamals_exam_catalog%rowtype; exam public.jamals_exams%rowtype; new_title text; new_date date; q jsonb; question_section text; question_options jsonb; correct integer; question_id uuid;
begin
 if public.jamals_role() is distinct from 'Admin' then raise exception 'Admin required'; end if;
 if p_action='list' then
   return (select coalesce(jsonb_agg(to_jsonb(x) order by x.title),'[]') from (
     select e.id,e.title,b.track,b.sitting,e.exam_date,e.catalog_scheduled,
       (select count(*) from public.jamals_questions where jamals_questions.exam_id=e.id and jamals_questions.retired_at is null and jamals_questions.section='Reading') as reading,
       (select count(*) from public.jamals_questions where jamals_questions.exam_id=e.id and jamals_questions.retired_at is null and jamals_questions.section='Writing') as writing,
       (select count(*) from public.jamals_questions where jamals_questions.exam_id=e.id and jamals_questions.retired_at is null and jamals_questions.section='Math') as math
     from public.jamals_exam_catalog b join public.jamals_exams e on e.id=b.exam_id where b.removed_at is null
   ) x);
 end if;
 if p_action in ('create','metadata','date') then
   new_title:=btrim(p_input->>'title'); new_date:=(p_input->>'date')::date;
   if p_action<>'date' and coalesce(length(new_title),0) not between 1 and 120 then raise exception 'Enter a name'; end if;
 end if;
 if p_action='create' then
   insert into public.jamals_exams(title,level,exam_date,group_name,teacher,catalog_scheduled)
     values(new_title,'Foundation',coalesce(new_date,current_date),'Question bank','Unassigned',new_date is not null) returning id into p_id;
   insert into public.jamals_custom_exam_banks(exam_id,track,sitting)
     values(p_id,p_input->>'track',p_input->>'sitting');
 else
   select * into strict exam from public.jamals_exams where id=p_id for update;
   select * into bank from public.jamals_exam_catalog where exam_id=p_id and removed_at is null;
   if bank.exam_id is null and (p_action<>'date' or not public.jamals_managed_exam(p_id)) then raise exception 'Unknown exam'; end if;
   if p_action in ('date','metadata') then
     if bank.exam_id is null and new_date is null then raise exception 'Choose an exam date'; end if;
     update public.jamals_exams set title=case when p_action='metadata' then new_title else title end,
       exam_date=coalesce(new_date,exam_date),catalog_scheduled=new_date is not null where id=p_id;
   elsif p_action='remove' then
     if exists(select 1 from public.jamals_attempts a join public.jamals_exams e on e.id=a.exam_id
        where (e.id=p_id or e.question_bank_id=p_id) and a.status='in_progress') then raise exception 'Exam has active attempts'; end if;
     if exists(select 1 from public.jamals_exams e where e.question_bank_id=p_id and e.enabled)
     then raise exception 'Archive scheduled copies first'; end if;
     update public.jamals_exam_banks set removed_at=clock_timestamp() where exam_id=p_id;
     update public.jamals_custom_exam_banks set removed_at=clock_timestamp() where exam_id=p_id;
   elsif p_action='questions' then
     return (select coalesce(jsonb_agg(to_jsonb(x) order by x.section,x.id),'[]') from (
       select id,jamals_questions.section,prompt,passage,jamals_questions.options,correct_index as correct
       from public.jamals_questions where exam_id=p_id and retired_at is null
     ) x);
   elsif p_action in ('save_question','remove_question') then
     q:=p_input; question_id:=(q->>'id')::uuid;
     if question_id is not null then
       update public.jamals_questions set retired_at=clock_timestamp() where id=question_id and exam_id=p_id and retired_at is null;
       if not found then raise exception 'Question changed; reload the bank'; end if;
     end if;
     if p_action='save_question' then
       question_section:=q->>'section'; question_options:=q->'options'; correct:=(q->>'correct')::integer;
       if question_section is null or question_section not in ('Reading','Writing','Math') or coalesce(length(btrim(q->>'prompt')),0) not between 1 and 8000
          or jsonb_typeof(question_options) is distinct from 'array' or jsonb_array_length(question_options)<>4
          or exists(select 1 from jsonb_array_elements(question_options) o where jsonb_typeof(o)<>'string' or length(btrim(o#>>'{}')) not between 1 and 2000)
          or correct is null or correct not between 0 and 3 then raise exception 'Invalid question'; end if;
       insert into public.jamals_questions(exam_id,module,section,prompt,passage,options,correct_index)
       values(p_id,case question_section when 'Reading' then 'eng1' when 'Writing' then 'eng2' else 'math1' end,question_section,
         btrim(q->>'prompt'),nullif(btrim(q->>'passage'),''),question_options,correct);
     end if;
   else raise exception 'Unknown action'; end if;
 end if;
 insert into public.jamals_audit(actor,action,reason,new_scores)
 values(auth.uid(),'exam:'||p_action,p_id::text,jsonb_build_object('exam_id',p_id,'date',new_date));
 return to_jsonb(p_id);
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.jamals_schedule_bank(uuid,text,date)'::regprocedure);
 d:=replace(d,'track=g.track and sitting=p_sitting','track=g.track and sitting=p_sitting and removed_at is null');
 d:=replace(d,'q.exam_id=bank and q.section','q.exam_id=bank and q.retired_at is null and q.section');
 execute d;
 d:=pg_get_functiondef('public.jamals_claim_before_groups(text)'::regprocedure);
 d:=replace(d,'where exam_id=coalesce(e.question_bank_id,e.id)','where exam_id=coalesce(e.question_bank_id,e.id) and retired_at is null');
 execute d;
end $$;
revoke all on function public.jamals_exam_manager(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.jamals_exam_manager(text,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
