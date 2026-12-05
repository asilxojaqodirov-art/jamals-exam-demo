# Staging exam guard

Only `manager-demo-clean` and Supabase `uapviogjpcxhotqfayvj`. No production changes.

## Controls

The installer and WPF fallback record the active session before checks and enable fullscreen,
always-on-top, no-minimize and a low-level keyboard hook after device/face checks succeed.
Alt+F4 is swallowed and reported, Alt+Tab/Windows/Ctrl+Esc/Alt+Esc are swallowed while the hook
is active, and focus loss brings the application forward. Both shells block a second instance.
The visible Leave exam control and window-close requests require two confirmations and a
successful server abort. The session journal is cleared only after a terminal server response.
On the next launch an unfinished journal is reported as `process_interrupted`, then cleared.
A crash, power failure and forced termination cannot be reliably distinguished; do not treat
this event as proof of deliberate misconduct. An interrupted session remains blocked offline
until the server can accept the report.

Windows secure desktop (Ctrl+Alt+Del), administrator process termination, screenshots from
other tools, and another physical device cannot be prevented by this application. For stronger
school-managed isolation use Windows Assigned Access/Shell Launcher policies. No system-wide
policies, registry blocks, or Task Manager restrictions are installed by this package.

Web blur/visibility loss pauses answers. Resume needs 5 seconds, browser focus, one face, and
proctor release after three same-reason warnings. Beforeunload/pagehide submits a keepalive
abort; browsers do not guarantee delivery on a crash, power loss or lost network.

MediaPipe checks face presence/count from the active camera every 5 seconds. Absence warns at
5 seconds since the last good check and pauses at 15; multiple faces warn on detection and
pause after 10 seconds of persistence. Polling adds up to 5 seconds of latency. Detector failure
also pauses. This is not identity recognition, gaze tracking, liveness verification or proof
of cheating. Identity review stays with the proctor. Detection warnings use `guard_warnings`
and do not increase the legacy grading/disqualification counter. Three warnings of one reason
require Admin/Proctor review through the live CAM card. A face pause keeps the camera/mic/screen
tracks, LiveKit publisher and attendance capture timers active.

## School-PC acceptance test

Use a separate unused staging code, never the manager code. Allow camera/mic/window share,
show one face, and start. Alt+F4 must warn without closing; Alt+Tab must stay in the exam.
Try the Leave exam button and cancel each confirmation; then use a disposable attempt to
confirm twice and check ABANDONED/FAIL. Force-kill a separate disposable attempt and relaunch
online; verify the interruption record. Ctrl+Alt+Del remains available by Windows design.

Cover the camera for 6–10 seconds (warning), then 16–20 seconds (pause). Show a second face for
10–15 seconds. Restore one face, wait 5 seconds and resume. Repeat one warning reason three
separate times; only Admin/Proctor release plus a fresh face check should permit resume. Confirm
CAM warning badges, Logs, Results warning counts, live video and attendance images throughout.

## Verification

`npm test` includes timing boundaries. `tests/sql/exam-guard.sql` exercises real staging RPCs
inside a rollback transaction, with a separate code and no retained test data. The real bundled
MediaPipe model was tested in Chromium with blank/one-face/two-face controlled image fixtures.
Native shortcut enforcement needs the school-PC test; Windows CI proves compilation/packaging.
