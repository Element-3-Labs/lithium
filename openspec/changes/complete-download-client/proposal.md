## Why
The Downloads page shows each torrent's progress and little else. An admin used to a full torrent client misses the details (files, trackers, seeding goal), list tools (filters, sort, bulk actions) and controls (speed limits, how many run at once, recheck). And the torrent port is often closed: the router refuses the engine's UPnP request and nothing says so, which slows every download.

## What Changes
- **Details popover** on each download: its files (size and progress each, a box to skip a file), trackers, hash, source, folder, added and finished dates. `GET /api/v1/downloads/{id}/details`; `PUT /api/v1/downloads/{id}/files` chooses the files to download.
- **Seed goal**: a seeding download shows what it seeds towards (ratio and/or time, the indexer's rule or the global one) and what is left.
- **Filters** (All, Downloading, Seeding, Paused, Done, Failed, with counts; empty ones hidden) and **sort** (newest, queue order, name, progress, size).
- **Summary bar**: total download and upload speed, how many are active and seeding, free space in the downloads folder, and the torrent port's status.
- **Bulk actions**: pause all, resume all, remove finished downloads (keeping their files).
- **Speed limits**: download and upload limits (in Download settings, with working defaults: 2 MB/s down, 512 KB/s up) switched on and off from the page ("Limit speed").
- **Active limit**: at most N downloads run at once (default 3; 0 for no limit). The others wait in line (state `waiting`), in an order the admin can change.
- **Recheck**: verifies a download's files on disk and asks its trackers for peers again.
- **Posters**: each row shows the poster (or album cover) of the title it's for, when known.
- **Done alerts**: a notification when a download without a library finishes (imported ones already notify).
- **Port forwarding**: Lithium asks the router itself (UPnP), retries with a permanent lease when the router only accepts those, and moves to another port when the port is taken by another device. The status (open, refused with the reason, no router found, off) shows in the summary bar and in Download settings, with the port to forward by hand when UPnP can't.

## Capabilities
### Modified Capabilities
- `downloads`: download details and file choice, seed goal, list tools, speed and active limits, recheck, port forwarding status.

## Impact
- Server: `acquire/torrents.rs` (details, files, queue, limits, recheck, seed goal, port forwarding), `api/downloads.rs` (endpoints, settings), a migration (queue position), `igd-next` (already built for iroh) as a direct dependency.
- Web: `pages/server/[key]/downloads.tsx`, a `Popover` UI component, Download settings, `SystemNotifications.tsx`.
