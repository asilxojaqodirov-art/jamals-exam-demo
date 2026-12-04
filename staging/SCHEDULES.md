# Group exam dates (staging)

Branch: `manager-demo-clean`. Apply only to `uapviogjpcxhotqfayvj`.

Database source: `group-exam-schedules.sql`, then `schedule-catalog-foundation.sql`.
The deployed migration history includes `schedule_list_aliases`, a correction now included in the first source file.

Schedules owns date/time editing (Asia/Tashkent). Its primary key is `(bank_id, group_id)`;
`exam_id` points to the execution used by existing codes and attempts. Existing dates and
IDs are preserved; historical times are shown as “Time not set”. A removed schedule clears
its date/time and disables its execution, retaining results and audit history. Schedules
with issued codes or started attempts cannot be moved/deleted. Catalog names and questions
remain separate. Empty question banks may be scheduled, but attendance codes require 30
active questions in each section.

Foundation Midterm uses a copy of the existing verified real 90-question bank. Foundation
Final is empty for authoring. Existing custom catalog entries are preserved.

## Verification

- `npm test` and `npm run build`.
- `tests/sql/group-exam-schedules.sql` runs against staging in a rollback transaction using
  the existing Admin role. It checks Dec 10 vs Dec 12→13, time isolation, audit, delete/restore,
  catalog name-only edits and access denial. No codes are issued or claimed.
- Signed-in browser: Question Bank has zero date inputs; editor aligns at desktop/mobile.
- Schedules: Foundation Midterm, `[TEST] Bootcamp 1`, Dec 10 09:00; same exam, `[TEST] Pre 2`,
  Dec 12 10:30; edit only Pre 2 to Dec 13. Dashboard Edit date opens that exam's filter.
- Click Dashboard, Rankings, Users, Schedules, Question Bank quickly. Last tab wins;
  navigation stays enabled. Also switch while a request is in flight. A failed load must
  retain the previous page and show an error, with navigation still usable.
