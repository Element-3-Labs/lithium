## 1. Server

- [x] 1.1 Migration: `users.notify_libraries`, `notification_channels.filters`, `server_channels.filters`, `new_titles_pending`, `announced_titles`
- [x] 1.2 `notify`: `Filters` / `Announce`, the effective filter of a person and a channel, `NewTitle` listings composed per person and channel; unit tests
- [x] 1.3 `sources`: scans queue new titles; `flush_new` waits for details (or 30 min), merges scans, tells albums, first scans and skips titles already announced; ticker and metadata events flush; each event on its own task
- [x] 1.4 Address checks for non-admins' channels (save and send); 🚫 on declined requests; the device test fails with no app open
- [x] 1.5 API: filters on `/me/notifications`, `/me/channels/{id}`, `/server/channels/{id}`; regenerate the API client
- [x] 1.6 Integration tests: age limit, filters (person, channel, server channel), waiting, first scan, albums, re-announce, addresses

## 2. Web

- [x] 2.1 Shared library and genre pickers; "What counts as new"
- [x] 2.2 Personal settings: filters under "What you get", "As above / Choose" per channel
- [x] 2.3 Server channels: genres and what counts as new

## 3. Checks

- [x] 3.1 e2e `notifications.mjs`, `notification-channels.mjs`, `server-channels.mjs`
- [x] 3.2 Fold the `notifications` and `notification-posters` changes into the main spec
- [x] 3.3 Pre-commit checks
