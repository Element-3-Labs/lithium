# Design

## Context
Downloads are managed in `acquire/torrents.rs` (engine, queue via `enforce_queue`, seeding via `seed_goal`, per-torrent caps via `own_limits` applied when a torrent is added) and served by `api/downloads.rs`. The page is `apps/web/src/pages/server/[key]/downloads.tsx`.

## Decisions
- **Replace = remove with files + `Job::Entry`.** `grab_history` already keeps a grabbed release from being grabbed again for that entry, so a fresh search takes the next best one. No new state.
- **Announce = pause then resume in the engine** (`shortcut:`: librqbit 9.1 has no reannounce call). Resuming restarts its tracker and DHT announces.
- **Start now = a `start_now` flag** read by `enforce_queue`; flagged downloads run and are skipped when counting slots. Cleared on pause and completion.
- **Caps applied by re-adding the torrent**, the existing path for indexer upload caps (`reapply_caps`), generalized to download ids. Its files are checked again, as today.
- **Sharing goal: download → indexer → settings**, one more layer in `seed_goal`. Stop sharing reuses the "goal reached" transition.
- **Client-only tools** (filters, totals, choose library for several, shortcuts, remembered view, copy magnet) need no API.

## Risks / Trade-offs
- [Re-adding a torrent to apply caps rechecks its files] → only when its caps change; the dialog says so.
- [Space/Delete shortcuts acting by surprise] → only when focus is in the list, never while typing; not on TV.
