## 1. Server
- [x] 1.1 `jobs.rs`: keep a run's pace across a break of under 10 minutes; `step_part` counts part of the item under way
- [x] 1.2 `metadata/mod.rs`: matching and checking count each title as it's done
- [x] 1.3 Model downloads and optimized versions report their progress as part of the item
- [x] 1.4 Unit tests in `jobs.rs`

## 2. Tests
- [x] 2.1 e2e `apps/web/tests/e2e/matching.mjs`: with a slow model, the top-right pill shows the time left
- [x] 2.2 e2e `jobs.mjs`, `server-app-jobs.mjs` and `linked-servers.mjs` still pass

## 3. Release
- [x] 3.1 Changelog line at the next release: "Job pills say how long is left, during an AI match run too."
