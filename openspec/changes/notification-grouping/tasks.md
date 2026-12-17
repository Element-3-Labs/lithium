## 1. Server
- [x] 1.1 `new_titles_pending.last`; flush after 10 quiet minutes, 6 hours at most (`LITHIUM_NOTIFY_QUIET_SECS` for tests)
- [x] 1.2 Episodes of a new show or season are left out of the new-episodes notice
- [x] 1.3 No public "Now available" for a title its library will announce
- [x] 1.4 Server tests in `tests/it/notifications.rs`

## 2. Website
- [x] 2.1 `docs/notifications.md` and the catalog's "Notifications with posters"

## 3. E2E
- [x] 3.1 `apps/web/tests/e2e/new-titles.mjs`: a show arriving in two parts is told once
