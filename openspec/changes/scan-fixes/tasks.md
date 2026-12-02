## 1. When scans run
- [x] 1.1 No periodic polling: at start only never-scanned libraries are scanned; a one-minute scheduler retries offline folders that are due (one quick check of their library when back) and runs the optional `check_every_minutes` checks, measured from the end of the last scan and never while one runs
- [x] 1.2 Watchers and share notifications send the changed folder; the debouncer requests a targeted scan of those folders (a quick check when a watcher lost track)
- [x] 1.3 Migration `0041_check_every.sql`, `Library.check_every_minutes`, update validated to 15/60/360/1440 or null; Advanced choice in the library dialog

## 2. Faster, never overlapping
- [x] 2.1 Walk: folder dates come from their parent's listing; an unchanged folder is listed only for its subfolders' dates (unit test: an unchanged tree of 40 folders takes 2 calls)
- [x] 2.2 Share walks have no outer limit (each SMB call keeps its deadline), so no walk runs on unseen after its scan gave up

## 3. Quiet routine checks
- [x] 3.1 Only deep scans and scans that find files to add publish `started`/`progress` and show as `scanning`; a quiet check that changed nothing publishes nothing

## 4. Webhook
- [x] 4.1 `api/hooks.rs`: admin create/regenerate/turn off (hash stored in `settings`), public `POST /hooks/scan` with Bearer or `?token=`, `path`/`library` targeting, `..` and outside paths 404, 60 calls a minute (unit tests for paths and the limit)
- [x] 4.2 Libraries page: "Update from other apps" with the URL shown once, copy, make a new one, turn off, Sonarr/Radarr/Lidarr and curl examples
- [x] 4.3 Integration tests: auth, targeting, traversal, no periodic scan, quiet checks
