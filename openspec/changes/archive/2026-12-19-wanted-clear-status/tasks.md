## 1. Server

- [x] 1.1 `acquire/monitor.rs`: `Stage`, `WantedDownload`, `TargetStatus.download`, `attach_downloads` from the engine's list (a failed import first); unit test `download_stages`.
- [x] 1.2 `api/wanted.rs`: `WantedEntry.download` (a show: an aired, monitored episode's, a failed import first) and `library_name`; `status` unchanged.
- [x] 1.3 `tests/it/monitoring.rs` `failed_imports_report_and_retry`: finished → `importing`; failed → `import_failed` with the error (entry and list); imported → `available`, no download.

## 2. Apps

- [x] 2.1 `packages/core` `wantedLine` (tested in `logic.test.ts`); the command palette's Wanted list uses it.
- [x] 2.2 Web: Wanted tiles and the title page header and episode rows use `wantedLine` and `wantedTone`; a failed import shows its error, Try again and Open Downloads.
- [x] 2.3 Apple TV: no wanted statuses shown there; nothing else to mirror.

## 3. Website and tests

- [x] 3.1 `apps/site`: "Wanted list" catalog entry and `automation.yaml`.
- [x] 3.2 e2e `apps/web/tests/e2e/grab.mjs`: the tiles say "Downloading 42%", "Downloaded, adding to Movies", "Couldn’t add to Movies"; the title page shows the error and Try again calls the import.
