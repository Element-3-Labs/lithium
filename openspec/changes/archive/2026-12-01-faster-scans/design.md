## Measurements
The test tree was a local scratch tree of 200 shows × 10 seasons × 10 episodes: 20,000 files in 2,201 folders. Each scan was timed through `scanner.scan`/`scan_with`, with an ignored test, `scan::bench_scans`.

| | Before | After |
|---|---|---|
| First scan | 2.66 s | 2.56–2.63 s |
| Rescan, nothing changed | 0.55 s (full walk: 2,201 listings + 20,000 file stats) | 0.047 s (quick: 2,201 folder stats, no listing) |
| Deep rescan, nothing changed | (same as the rescan above) | 0.65–0.69 s |
| Server answering after a restart | after every library's full scan | 0.1 s; libraries scanned within the hour aren't rescanned |

The network share (SMB `/Volumes/Walter`) was unmounted during this work, so it wasn't measured. There, a quick scan saves the file stats and listings, which are network round trips.

## Decisions
- **What a scan knows from the last one:** each folder's date (in nanoseconds) and its artwork/NFO files go in `scan_dirs`.
  - A folder whose date didn't change isn't listed: its subfolders come from `scan_dirs`, and its media files from `media_files`.
  - The date is read before listing, so a change during the listing shows as a newer date at the next scan.
- **Files edited in place:** they don't move their folder's date, so they're left to the daily deep scan.
- **Targeted scans** (`Mode::Dirs`): they list the given folders and those up to the root, which finds new show or season folders. Other known folders are trusted without a stat.
- **Network shares:** detected with `statfs` (macOS `f_fstypename`, Linux `f_type`, Windows UNC paths). They're polled; local folders rely on watchers, plus an hourly quick scan.
- **Offline folders:** handled by a bounded probe, a per-folder busy flag (never two blocking calls on one folder), and a per-volume lock for listings.
- **Polling pace:** a fixed 5 minutes (`shortcut:`). A setting can come if someone needs another pace.
