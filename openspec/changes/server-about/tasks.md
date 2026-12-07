## 1. Server
- [x] 1.1 `Config` records where the data folder came from and the config file read; `--launched-by` / `LITHIUM_LAUNCHED_BY`; unit test.
- [x] 1.2 `AppState.config`; `GET /stats/server` (`api/server_about.rs`) with cached folder sizes and the primary network address; unit and integration tests.
- [x] 1.3 The desktop app sets `LITHIUM_LAUNCHED_BY=desktop`.

## 2. Web
- [x] 2.1 `dataFolderHint` and `storagePartLabel` in `packages/core`, with tests.
- [x] 2.3 "Most listened": `top_albums` in `/stats/activity`, the panel, tests.
- [x] 2.2 "About this server" on the Overview (`ServerAbout.tsx`); the overview e2e checks it.

## 3. Docs and checks
- [x] 3.1 README mentions it.
- [x] 3.3 The Overview in four tabs (Status, Activity, Collection, System), kept in `?tab=`; e2e updated.
- [ ] 3.2 Pre-commit checks; check by hand on 8730 and in the desktop app.
  - Done: the checks and an audit (each tab now has a heading). Still to do: the look on 8730 and in the desktop app.
