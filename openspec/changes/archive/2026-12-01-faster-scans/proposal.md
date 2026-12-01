## Why
Every start rescanned every library in full before the server answered, and every hour each library was walked again, file by file. On a network share (the libraries on `/Volumes/Walter`) that's slow. A share that stops answering left server threads stuck in the kernel and the server not listening at all. A finished download also triggered a full scan of its library.

## What Changes
- **Startup:** the server listens first; watchers, resuming file moves and downloads run in the background.
- **When scans run:** a restart only scans what's due:
  - **deep:** for a library never scanned, or not deep-scanned for a day;
  - **quick:** for network shares, polled every 5 minutes because watchers can't see their changes, and for local folders an hour after their last scan;
  - otherwise, nothing.
- **Quick scans:** they check each folder's date and list only the folders that changed. A folder's date moves when an entry is added, removed or renamed in it. Unchanged folders keep their recorded files and artwork, with no file checked. When nothing changed, nothing else is done.
- **Deep scans:** daily, and on "Scan now", they list everything and check every file, catching files edited in place.
- **Offline folders:**
  - each library folder is probed in a blocking thread bounded to 5 s, with at most one call in flight per folder, so a hung share never piles up threads;
  - an offline folder keeps its items, the library says "Offline: can't reach …", and it's tried again after 1 minute, then up to an hour; "Scan now" tries at once;
  - listings run one at a time per volume.
- **Finished downloads:** they index just the folders the import touched (targeted scan), not the whole library.

## Capabilities
### Modified Capabilities
- `library-scanning`: when scans run, quick and deep scans, offline folders, startup.
- `media-import`: a finished download is indexed by a targeted scan.

## Impact
- **Server:** `library/scan.rs`, `lib.rs` (startup order), `api/libraries.rs` ("Scan now" is deep), `acquire/import.rs`, migration `0037_scan_dirs.sql`.
- **Dependencies:** `libc` (statfs) is added; `walkdir` moves to dev-dependencies.
- **Web:** `LibraryStatus` shows the server's offline message.
