# Manager demo script

Use the manager code in the local handoff file. Reserve the five test codes for separate checks.

| Step | What to click | What you should see | What to say | Fallback |
| --- | --- | --- | --- | --- |
| 1 | Open the [student preview](https://jamals-exam-student-staging-n86eibnvi-as1ls-projects.vercel.app) | Student login | “This is the staging student portal.” | Reload the exact preview URL. |
| 2 | Select the Manager demo entry in the handoff | The student page has one exam-code field | “The manager code selects the six-question demo.” | Check that you picked the Manager demo row. |
| 3 | Enter the manager code and click **Continue** | Welcome with the claimed exam identity | “Every attempt starts with a real single-use code.” | Check the date and code. A burned code needs a fresh one. |
| 4 | Check **Name** and **Group**, then click **Instructions** | Manager Preview, its staging group, and section instructions | “The identity and group come from the staging record.” | Stop if the identity is wrong. Check the code assignment in admin. |
| 5 | Open **Device checks**, then click **Allow Camera**, **Allow Mic**, and **Allow Screen**. Share the exam tab. | Three GRANTED labels. Start stays disabled until all three are granted. | “The portal checks each device separately.” | Check browser permissions and reconnect the denied device. |
| 6 | Click **Start** | Reading question 1 of 2 | “The demo removes the waits and keeps the device checks.” | If Start stays disabled, read the denied device label. |
| 7 | Select an option on each question. Use **Next**, **Finish module**, **Continue to Math**, and **Submit exam** in order. | Two Reading, two Writing, and two Math questions | “These are the first two questions from each real section.” | If a device disconnects, restore it and click **Resume**. |
| 8 | Read **Result** | Large PASS or FAIL, with section breakdowns out of two | “The server scores the answers and returns the breakdown.” | Check the attempt in **Results** before claiming another code. |
| 9 | Open the [admin preview](https://jamals-admin-staging-kv32tyug1-as1ls-projects.vercel.app) and use **Staff sign in** | Staff portal with the assigned role | “Staff accounts have separate access.” | Use the staging credentials stored in Codex Secrets. |
| 10 | Open **Results**, search Manager Preview, and click **View attempt** | Name, group, score, latest selfie, and audit log visible to Admin | “Here is the attempt record, score, and completion event.” | Check **Live Monitoring**, **Selfies**, or **Logs**. The browser needs time to deliver its first image. |
