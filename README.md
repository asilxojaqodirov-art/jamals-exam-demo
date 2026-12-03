# JAMALS EXAM PORTAL

Two independently deployed static apps for staging. The `student/` and `admin/` directories are deployment roots. Run `npm test` and `npm run build` from this directory.

Foundation Midterm runs Reading, Writing, a ten-minute break, and Math. Each scored section has 30 questions. The manager demo uses a dedicated staging code and the first two questions of each section. Both modes claim through staging and require the device checks.

Exam dates use Asia/Tashkent. Staging burns codes on claim. Browser close sends a keepalive request to record abandonment. Delivery depends on browser and network availability.

The admin portal requires a role and logs device exceptions, bans, and borderline overrides. The student build contains public client configuration and no grading key.

The ignored local handoff contains the preview URLs and demonstration codes. See [the manager script](MANAGER-DEMO-SCRIPT.md) and [the morning checklist](DEMO-CHECKLIST.md).
