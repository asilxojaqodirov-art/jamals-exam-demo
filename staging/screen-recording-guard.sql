-- Staging-only update. Recording warning is logged through GUARD_WARNING; its
-- pause threshold is enforced by the client after ten continuous seconds.
begin;
do $migration$
declare definition text;
begin
 definition:=pg_get_functiondef('public.jamals_guard(text,text,text,uuid)'::regprocedure);
 if position('SCREEN_RECORDING_DETECTED' in definition)=0 then
  definition:=replace(definition,'''MULTIPLE_FACES''','''MULTIPLE_FACES'',''SCREEN_RECORDING_DETECTED''');
 end if;
 definition:=replace(definition,'repeats>=3 or p_reason=''TAB_SWITCH''',
   '(repeats>=3 and p_reason<>''SCREEN_RECORDING_DETECTED'') or p_reason=''TAB_SWITCH''');
 execute definition;
end $migration$;
notify pgrst,'reload schema';
commit;
