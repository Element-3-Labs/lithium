## Decisions
- **The pass is dropped, not asked to stop.** `Jobs::while_on` runs a pass until it ends or its job is
  turned off; no pass needs checks of its own. A conversion cut short goes back to waiting, its part file
  removed.
- **One setting, `jobs_off`**: a list of job ids. A job added later is on.
- **The server app has no account**, so it can't call `/activity`. `/manager/activity` and `/manager/jobs`
  do the same for it only: from this computer, with the launch secret, 404 for anyone else. The app's
  window can ask for backups, restore and jobs, nothing more.
- **Intros and credits off means no skip buttons on new episodes**, even when the file has chapter
  markers: the same job reads them. The switch says so.
