# Spec Delta

## Purpose
What the server is doing in the background, what waits for what, and how admins steer it.

## ADDED Requirements

### Requirement: Jobs
Every kind of background work SHALL be reported as a job, admins only: library scans, matching, details, artwork, media analysis, preview pictures, genres, connection syncs, organizing, offline copies, torrent downloads, monitoring searches, streaming checks and the indexer catalog. `GET /api/v1/activity` SHALL return each job with:
- its name and the worker it runs on;
- its state: `running`, `waiting` (with the job it waits behind), `paused` or `idle`;
- what it works on now, how many items are left, and the time left once there's a pace;
- the controls it supports.

It SHALL also return the runs finished or failed in the last 24 hours, with when they ended and how many items they did. Changes SHALL be pushed as `activity` events.

#### Scenario: Waiting behind another job
- **WHEN** an admin queues 425 titles for AI matching while the matcher is fetching details for 900 titles
- **THEN** Activity shows "Matching: 425 titles, waiting behind Details (900 left)"

### Requirement: Steering jobs
For a job that supports it, `POST /api/v1/activity/{job}/cancel` SHALL drop what it has queued and let the current item finish. Cancelled titles SHALL go back to their state before the run: unmatched for an AI run, matched for wrong-matches checks. `pause` SHALL stop the job before its next item until `resume`. `first` SHALL make it run before the other jobs on its worker until it is done. Unsupported controls SHALL respond `400`; non-admins get `403`.

#### Scenario: Cancel a run started by mistake
- **WHEN** an admin cancels "Wrong matches" with 1,200 left
- **THEN** within one item it stops, the 1,200 titles stay matched as they were, and Activity lists it as cancelled

#### Scenario: AI matching first
- **WHEN** an admin chooses Run first on Matching while Details runs
- **THEN** Details stops after its current batch and Matching runs, then Details resumes

### Requirement: Activity page and "starts after"
Server → Activity SHALL show the running jobs, then the waiting ones with what they wait behind, then the last runs, each with its controls, live, all with a D-pad.

Where the app starts background work (Matches' AI and wrong-matches runs, a library scan or refresh, offline copies, a connection sync), a job that waits SHALL say what it starts after, and link to Activity.

#### Scenario: Matches explains the wait
- **WHEN** AI matching waits behind Details
- **THEN** the Match with AI section reads "Starts after Details (900 left) · See activity"
