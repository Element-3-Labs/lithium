# Proposal

## Why
The server runs a dozen kinds of background work (scans, matching, details, artwork, pictures, genres, syncs, offline copies, downloads…), each on its own queue, and none says what it's doing or what it waits for. A person who starts AI matching sees "425 titles left" and nothing moves, because the same worker is still fetching details for 900 other titles. There's nowhere to see this, nor to stop a run started by mistake (W6 Activity, W9 tasks and scheduler).

## What Changes
- **A job registry on the server.** Every background worker reports its jobs:
  - name, state (running, waiting and behind what, paused, idle);
  - current item, count left and time left;
  - recent finished and failed runs.
- **`GET /api/v1/activity`** lists them (admins). An `activity` event keeps clients live.
- **Controls:** `POST /api/v1/activity/{job}/cancel`, `/pause` and `/resume`, and `/first` to run a job ahead of the ones it shares a worker with.
  - Cancel drops the job's queue and lets the current item finish.
  - Each job says which controls it supports.
- **Server → Activity:** a new page showing running jobs first, then waiting ones (each with "starts after …"), then the last runs, with Cancel, Pause and Run first buttons.
- **Waiting is said where work starts:** Matches (AI and wrong-matches runs), library scans and refreshes, offline copies and connection syncs say "Starts after Posters and info (900 left)" when they wait, and link to Activity.

## Capabilities

### New Capabilities
- `server-activity`: the job registry, its API and events, the controls, and the Activity page.

### Modified Capabilities
<!-- none: pages that start work only gain a "starts after" line from the registry -->

## Impact
- **Server:**
  - `src/jobs.rs` (the registry);
  - each worker reports to it: `metadata` (matching, details, artwork), `library::scan`, `analysis`, `library::pictures`, `library::genres`, `connections`, `library::organize`, `playback::offline`, `acquire::torrents`, `acquire::monitor`, `acquire::availability`, `acquire::catalog`;
  - `api/activity.rs`.
- **Web:**
  - `pages/server/[key]/activity.tsx` and a link in the server sections;
  - a shared "starts after" line used by Matches, the library cards, Offline and Connections.
- **No migration:** the registry lives in memory; finished runs are kept for the last 24 hours.

## Non-goals
- No scheduler of its own: workers keep their queues and timing. The registry reports on them and steers them.
- No reordering between workers that run in parallel (a scan and a download don't wait for each other). Only jobs that share a worker can be put first.
- No history beyond 24 hours or across restarts, and no logs page (separate W9 item).
- Torrent downloads keep their own page; Activity shows only that they run and links to it.
