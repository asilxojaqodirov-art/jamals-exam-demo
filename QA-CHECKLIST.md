# Staging exam acceptance checklist

Use separate staging QA codes. Keep the manager's code unused until the presentation.

1. [ ] Open the student preview and check the login page.
2. [ ] Submit an invalid code and check the Uzbek error.
3. [ ] Submit an expired code and check the Uzbek error.
4. [ ] Submit a banned student's code and check the Uzbek error.
5. [ ] Claim an unused test code and check Name and Group.
6. [ ] Try the claimed code again and check that it is rejected.
7. [ ] Open Device checks and confirm Start is disabled.
8. [ ] Grant only Camera and Mic. Confirm Start is disabled.
9. [ ] Share the exam tab or app window. Confirm all three checks show GRANTED.
10. [ ] Click Start and confirm Reading shows 30 questions.
11. [ ] In Live Monitoring, confirm the selfie and screen snapshot appear.
12. [ ] Check that a new snapshot arrives after 10 seconds and a new selfie after 30 seconds.
13. [ ] Disconnect a device. Confirm the attempt pauses and records a warning.
14. [ ] Restore the device and click Resume. Repeat with a dedicated test attempt to verify FAIL after three drops.
15. [ ] Disconnect the network and confirm the question controls disappear. Reconnect and resume.
16. [ ] Close a dedicated attempt tab. Confirm ABANDONED + FAIL and rejection when reopening with the same code.
17. [ ] Confirm Reading, Writing, Break, and Math advance only when their timers allow.
18. [ ] Confirm the calculator appears only in Math and the result shows each section score.
19. [ ] In admin, search by name or code suffix, filter results, export CSV, and open attempt details.
20. [ ] Verify an eligible borderline override needs a reason and creates an audit entry.
