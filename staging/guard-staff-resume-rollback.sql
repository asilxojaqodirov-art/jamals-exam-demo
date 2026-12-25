-- Staging-only rollback for staging/guard-staff-resume.sql.
-- Removes the staff resume function. Pauses go back to the old rule: the
-- student must pass a fresh face check. GUARD_STAFF_RESUME audit rows are
-- kept as history. Attempts already resumed stay resumed, and the minutes
-- given back stay given back.
-- After rollback the admin "Let student continue" button returns an error.
-- The student page only uses jamals_guard 'status', which still exists.
begin;
drop function if exists public.jamals_guard_staff_resume(uuid,text);
commit;
