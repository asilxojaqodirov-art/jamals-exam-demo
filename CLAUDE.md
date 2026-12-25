# Project instructions for AI agents

## Staging URLs (rule from the owner, 2026-12-26)

Always deploy staging to the same stable student and admin URLs.
Always report only those URLs.
Never report changing preview URLs unless the owner asks.

- Student staging: https://jamals-exam-student-staging.vercel.app/
- Admin staging: https://jamals-admin-staging.vercel.app/

To put an unmerged branch on staging, point both aliases at that branch's
READY Vercel deployments (alias change only). Do not merge, and do not
create a production deploy. Write down the old deployment ids so the change
can be undone. A push to manager-demo-clean deploys again and moves both
aliases back to that branch.

## Standing rules

- Staging only. Production: do not touch. No merge to main.
- Env var names only; values live in Vercel. Never print or commit secrets,
  service_role keys, passwords, or real student data/codes.
- Schema change = migration file + reason + rollback, staging only, and only
  after the owner approves.
