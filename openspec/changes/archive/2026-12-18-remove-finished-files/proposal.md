## Why

"Pause" and "Pause all" failed: a download waiting its turn in the queue is already paused in the torrent engine, which refuses to pause it again, so Pause answered an error and Pause all stopped at the first such download, leaving the rest running. And "Remove completed" kept every file in the downloads folder, so it filled up with copies the libraries already had.

## What Changes

- Pause works on a download waiting its turn or still fetching its details (it stays paused once added); Resume works on one the engine already runs. Pause all and Resume all go through every download, even when one fails.
- **Remove completed** also deletes the finished downloads' files from the downloads folder. A file that is itself a library's (a library folder inside the downloads folder) is never deleted; libraries keep their own copies.

## Capabilities

### New Capabilities

### Modified Capabilities
- `downloads`: Download control (pausing, Remove completed).

## Impact

- Server: `acquire/torrents.rs` (`pause`, `resume_download`, `pause_all`, `resume_all`, `hand_over`, `remove_finished`), `api/downloads.rs` doc.
- Web: the Remove completed dialog and its message say the files go (`pages/server/[key]/downloads.tsx`); docs `apps/site/src/content/docs/downloads.md`.
