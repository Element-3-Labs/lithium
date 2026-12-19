# Tasks

## 1. Server

- [x] 1.1 Migration `0118_grab_rejected.sql`: `grab_history.rejected`.
- [x] 1.2 `torrents.remove()` marks a finished download's grab rejected; `POST /downloads/{id}/replace` marks the replaced one. `grab_best` skips only rejected grabs and releases in Downloads.
- [x] 1.3 `tests/it/monitoring.rs`: removed by hand is grabbed again, finished is not; after Replace, a person's search takes the removed 720p again but never the replaced release.

## 2. e2e

- [x] 2.1 `apps/web/tests/e2e/release-to-library.mjs`: Grab the best match, Remove from Downloads before it finished, Grab the best match finds the same release again.
