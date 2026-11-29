# Tasks

## 1. Data and parsing

- [x] 1.1 Add migration `0003_libraries.sql` (libraries, folders, access, items, media_files, unique indexes); verify migration test passes
- [x] 1.2 Implement `library/parse.rs` (movie, episode, music path fallback, video, sort title, match key, recognized extensions, sample/hidden skip); verify table tests cover every spec scenario

## 2. Libraries and access

- [x] 2.1 Implement library CRUD, folder validation, per-library access and `visible_library`, with `/libraries` and `/libraries/{id}/access` endpoints; verify tests: admin CRUD, 400 naming a bad folder, 403 for users, ungranted 404, granted user sees library, delete keeps files
- [x] 2.2 Implement `/filesystem` folder picker; verify tests: lists subdirectories without hidden ones, parent path, 400 on a file path, 403 for users

## 3. Scanning

- [x] 3.1 Implement the scan (walk, diff, import with tags via lofty, removals, orphan cleanup, unavailable-folder safety, scan status columns, events); verify integration tests on temp folders: each library kind, two versions of a movie, second scan reports zeros, deleted episode removes empty season/show, missing folder keeps items and records an error
- [x] 3.2 Implement the scanner coordinator (one scan per library, single rerun), scan on create/folder change/startup/`POST /scan`, hourly timer, and debounced filesystem watcher; verify tests: concurrent requests coalesce, a file copied into a watched folder appears without a request

## 4. Browsing

- [x] 4.1 Implement `/libraries/{id}/items` (sort, q, paging, total), `/items/{id}` and `/items/{id}/children` with visibility checks and file names without paths; verify tests for sorting with articles, search, paging, children order, 404 for hidden libraries

## 5. Docs and integration check

- [x] 5.1 Document libraries, scanning rules and the inotify note in `crates/lithium-server/README.md`; verify by creating a library on a sample folder with the running binary and browsing it with curl
- [ ] 5.2 Verify `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` pass and CI is green
