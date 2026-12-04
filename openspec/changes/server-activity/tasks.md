# Tasks

## 1. Registry and API

- [ ] 1.1 `src/jobs.rs`: registry, states, time left, finished runs (24 h), throttled `activity` events; `GET /api/v1/activity` (admins). Verify: unit tests for state changes, pace and stalled; integration test for 403 and the shape.
- [ ] 1.2 Metadata agent reports matching, details and artwork, with waiting-behind and the yield. Verify: a test queues an AI run during details and sees "waiting behind Details", then running.

## 2. Workers report

- [ ] 2.1 Scans, analysis, pictures, genres, organize report. Verify: one test per worker sees start, step and finish.
- [ ] 2.2 Connection syncs, offline copies, torrents, monitor, availability, catalog report. Verify: as 2.1.

## 3. Controls

- [ ] 3.1 Cancel, pause/resume and run first, with each job's supported controls; AI and wrong-matches cancels restore titles. Verify: tests for each control, 400 for unsupported ones, and titles restored.

## 4. Web

- [ ] 4.1 Server → Activity page, live, with controls. Verify: e2e `tests/e2e/activity.mjs` in Chrome (a run shows, pause and resume, cancel), plus a D-pad pass.
- [ ] 4.2 `StartsAfter` on Matches, library cards, Offline and Connections. Verify: e2e step in `activity.mjs`: AI matching waiting behind details shows "Starts after".
