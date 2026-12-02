## Why
On a real server with two libraries on an SMB share, the libraries showed "Looking through your folders…" most of the time:
- **A check every 5 minutes, slower than 5 minutes.** Every library was checked every 5 minutes. Each quick check stated every folder one at a time over one connection: 20 s for 1,193 movie folders, 72 s for Music. Early ones took far longer, while both libraries were listed at once.
- **Overlapping walks.** A walk that outlived its 10-minute limit kept running unseen. It released the per-share lock and left the folder "busy", so the next checks failed at once and the two walks overlapped.
- **No backoff on the poll.** An offline folder was retried by every poll, every 5 minutes, ignoring its backoff.
- **Every check showed.** Every check, even one finding nothing, showed as scanning.

The owner also wants libraries updated only when something really changes: a change on disk, a finished download, "Scan now", or another app calling a webhook. Nothing on a timer by default.

## What Changes
- **Triggers:** a library is scanned on:
  - a change on disk: watchers on local folders, SMB change notifications on shares; only the changed folders are listed;
  - a finished download (targeted, as before);
  - "Scan now" (deep);
  - the new webhook.
- **No periodic scans by default.** At start, only libraries never scanned are scanned.
- **Optional interval:** per library, under Advanced, "Also check for changes" every 15 min, 1 h, 6 h or a day, for shares whose NAS doesn't report changes made on it. It's measured from the end of the last scan, and never overlaps a running one.
- **Offline folders** are retried with their backoff (1 min doubling to 1 h); when one answers again, its library gets a quick check.
- **Faster quick checks:** a folder's date comes from its parent's listing, so an unchanged folder is listed only when it has subfolders. That's one round trip for a whole folder of movie folders, instead of a stat each.
- **Share walks** have no outer time limit; each SMB call keeps its own deadline. A walk is never left running unseen.
- **Quiet routine checks:** only deep scans (Scan now, a new or never-scanned library) and scans that find files to add show as scanning. A routine check that finds nothing publishes nothing.
- **Webhook:** `POST /api/v1/hooks/scan`, authorized by a per-server token (`Authorization: Bearer` or `?token=`). It takes an optional `path` (a folder or file in a library: only that folder) or `library`, and otherwise scans everything.
  - **Answers:** 202 once queued. 401 for a bad token. 404 for a path outside every library or with `..`. 429 past 60 calls a minute.
  - **Admin settings:** create, regenerate (revoking the old token) and turn off, under Libraries → Update from other apps, with Sonarr/Radarr/Lidarr and curl examples. Only the token's hash is stored.

## Capabilities
### Modified Capabilities
- `library-scanning`: when scans run, scan events, quick scans, share folders, the webhook.

## Impact
- **Server:** `library/scan.rs`, `api/hooks.rs` (new), `api/libraries.rs`, `library/mod.rs`, migration `0041_check_every.sql`.
- **Web:** `ScanHook`, `LibraryDialog`, the libraries page.
- **API client:** schema.
