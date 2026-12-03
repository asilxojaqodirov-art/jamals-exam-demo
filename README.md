# JAMALS EXAM PORTAL

Two static web apps for the staging project. The `student/` and `admin/` directories are independent deployment roots. Run `npm test` and `npm run build` from the repository root.

Manager demo is available from the student sign-in screen. The demo runs entirely in the browser. Real attempts use the existing staging RPCs, with 1-based question numbers displayed and zero-based positions transmitted to match staging.

Exam dates are evaluated in Asia/Tashkent. Staging burns codes on claim. Browser close uses a keepalive request to record the abandonment. Delivery depends on browser and network availability.

The staff UI accepts only submitted borderline outcomes for overrides and requires a reason. The staging RPC records the audit entry. The current staging RPC rejects fractional shortfalls between 59 and 60, so those requests can be rejected by the server.
