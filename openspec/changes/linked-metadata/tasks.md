## 1. Server
- [x] 1.1 Migration `0098_linked_metadata.sql`: link columns on items, existing link-only titles `linked`, full re-copy
- [x] 1.2 Catalog sends the full info, `updated`, image flags, and episodes' ids, overview and air date
- [x] 1.3 `place` and `child`: new titles `linked` with their remote ids; updated ones re-copied unless locked; no local match asked
- [x] 1.4 Artwork: `linked::artwork`, `Source::Bytes`, `image_file` and the image URLs use the linked server
- [x] 1.5 Status `linked` skipped by matching, details, refresh and the Matches counts
- [x] 1.6 Tests: `tests/it/linked.rs` (info copied, artwork from the linked server, an update with a lock)

## 2. Clients
- [x] 2.1 API client regenerated; "Fix match" hidden for `linked` titles (web and Apple TV)

## 3. Website and e2e
- [x] 3.1 Sharing page point and catalog entry updated
- [x] 3.2 E2e `apps/web/tests/e2e/linked-servers.mjs`: the linked movie shows its poster and genres
