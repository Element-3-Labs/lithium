# Tasks

## 1. Registry and API

- [x] 1.1 `src/jobs.rs`: registry, states, time left, finished runs (24 h), throttled `activity` events; `GET /api/v1/activity` (admins). Verify: unit tests in `jobs.rs` (states, counts, controls); integration test for 403 and the shape.
- [x] 1.2 Metadata agent reports Matching titles, Looking for wrong matches, Fetching details and Saving artwork, with waiting-behind and the yield to newly queued work. Verify: `metadata::jobs_report_matching_and_take_cancel_and_pause`.

## 2. Workers report

- [x] 2.1 Scans (followed from `library.scan` events), reading files and making previews (waiting while something plays), pictures, genres, organizing. Verify: the integration test sees a scan's run.
- [x] 2.2 Connection syncs report while they run. Not reported yet: offline copies being prepared, torrents (Server → Downloads has them), monitoring, streaming checks and the indexer catalog. They're periodic or have their own page; a follow-up change can add them.

## 3. Controls

- [x] 3.1 Cancel (matching, wrong-match checks, details: their queue goes back as it was) and pause/resume (those, plus artwork, pictures, genres, previews), with each job's supported controls. Not built: "run first". Matching always runs first, and details and artwork already give way to newly queued work. Verify: integration test for pause, resume, cancel with the titles restored, 400, 404 and 403.

## 4. Web

- [x] 4.1 Server → Jobs page (first-level tab), live, with controls. Verify: e2e `tests/e2e/jobs.mjs` in Chrome (a paused run shows, cancel, resume).
- [x] 4.2 `StartsAfter` on Matches (AI matching, wrong-match checks) and on library cards whose titles wait. Offline and Connections never wait behind another job, so they don't need it. Verify: typecheck; manual check on Claudy.
