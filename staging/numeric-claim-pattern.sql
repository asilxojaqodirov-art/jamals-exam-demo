-- Staging-only: keep old ambiguity-safe letter codes claimable while accepting
-- new eight-digit codes containing any digit, including 0 and 1.
begin;
do $migration$
declare definition text;
begin
 definition:=pg_get_functiondef('public.jamals_claim_before_groups(text)'::regprocedure);
 if position('^[A-HJ-NP-Z2-9]{8}$' in definition)=0 then
  if position('^([0-9]{8}|[A-HJ-NP-Z2-9]{8})$' in definition)=0 then
   raise exception 'Unexpected student claim code validation';
  end if;
 else
  definition:=replace(definition,'^[A-HJ-NP-Z2-9]{8}$','^([0-9]{8}|[A-HJ-NP-Z2-9]{8})$');
  execute definition;
 end if;
end $migration$;
notify pgrst,'reload schema';
commit;
