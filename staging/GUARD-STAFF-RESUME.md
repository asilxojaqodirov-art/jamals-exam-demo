# Error resume: "Let student continue" (staging only)

Status: prepared, NOT applied. Apply only after the owner approves.

## Why

If the face check itself breaks (camera not ready, face model did not load),
the exam pauses with FACE_CHECK_UNAVAILABLE. The student cannot resume,
because resuming needs a working face check. The current proctor button only
appears after 3 warnings, and even then it does not unpause the exam. So the
student stays stuck.

## What changes

| File | Change |
|---|---|
| `staging/guard-staff-resume.sql` | New `jamals_guard_staff_resume(attempt, reason)`: Admin/Proctor only, reason 3–400 chars, ends the pause, returns lost minutes, audit `GUARD_STAFF_RESUME` |
| `staging/guard-staff-resume-rollback.sql` | Drops that one function; audit rows stay |
| `tests/sql/guard-staff-resume.sql` | Transactional check on real staging, always rolled back |
| `student/guard.js` | While paused, checks every 4 s; closes the pause screen by itself after staff allow; after that, a broken face check shows a banner but does not pause again |
| `admin/app.js` | Live Monitoring: "Let student continue" + required reason on every paused student |
| `test/guard-staff-resume.test.js` | Static tests for all of the above |

No table or column changes. No data changes.

## Exact staging apply steps (after approval)

1. Confirm the target is staging `uapviogjpcxhotqfayvj` (`jamals-exam-staging`), never production.
2. Check that the function does not exist yet:
   `select count(*) from pg_proc where proname='jamals_guard_staff_resume';` → must be `0`. If not 0, STOP.
3. Apply `staging/guard-staff-resume.sql` as migration `guard_staff_resume`.
4. Check that it exists and that anon cannot run it:
   `select has_function_privilege('anon','public.jamals_guard_staff_resume(uuid,text)','execute') as anon, has_function_privilege('authenticated','public.jamals_guard_staff_resume(uuid,text)','execute') as staff;`
   → `anon=false, staff=true`.
5. Run `tests/sql/guard-staff-resume.sql` in one go. Expect the `PASS:` line.
   It rolls back, so no test rows remain. Then check that nothing was left behind:
   `select count(*) from public.jamals_groups where name='[TEST] Staff resume transactional QA';` → `0`.
6. Point the stable staging URLs at this branch's deployments. Only after the
   owner's current retest is finished.
7. Live check with 2 devices:
   - Student: block the camera so the face check fails → "Exam paused".
   - Admin: the paused tile shows "Let student continue"; enter a reason; press it.
   - Student screen closes the pause within about 4 seconds, and the timer has the paused minutes back.
   - Data Management / audit shows `GUARD_STAFF_RESUME` with the reason.

## Rollback

Apply `staging/guard-staff-resume-rollback.sql`. The admin button then
returns an error, so point staging back to the previous deployment too.
Attempts already resumed stay resumed.
