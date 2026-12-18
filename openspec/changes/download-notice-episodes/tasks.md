## 1. Server
- [x] 1.1 Migration 0114: `downloads_told_pending`, one row per episode (a movie, a season pack), unique per title and episode
- [x] 1.2 The import records what it brought (`notify::sources::downloaded`) before finishing its wanted entry
- [x] 1.3 `flush_downloads`: movies at once, a show's episodes after the quiet window (6 hours at most), on the import event and the notices' ticker
- [x] 1.4 The line: "The Wire, S1 E2: The Detail", "The Wire, S1 E1–E3, E5, Season 2"
- [x] 1.5 Tests: the line (unit), grouping, double import and a movie at once (`tests/it/notifications.rs`)

## 2. Website
- [x] 2.1 Notifications docs: downloads named and grouped

## 3. E2E
- [x] 3.1 `apps/web/tests/e2e/wanted-episodes.mjs`: two episodes downloaded, one "Downloaded: The Wire, S1 E2–E3" on Alex's webhook
