## 1. Measure
- [x] 1.1 Timing logs for startup phases and scans (walk, import, folders listed and trusted, entries checked)
- [x] 1.2 Benchmark test `scan::bench_scans` on a 20k-file tree, before and after

## 2. Startup
- [x] 2.1 Listen first; scanner start, organize resume and torrents resume in the background, failures logged
- [x] 2.2 A restart only scans libraries that are due (`due`, with unit tests)

## 3. Quick, deep and targeted scans
- [x] 3.1 `scan_dirs` table: folder dates and artwork files (migration 0037), `last_deep_scan_at`
- [x] 3.2 One walk that lists only changed folders, follows links once, and keeps unreadable folders' items
- [x] 3.3 Requests merge (deep > quick > folders); "Scan now" is deep
- [x] 3.4 Tests: added deep inside, removed, renamed folder, edited in place (deep only), unreadable folder

## 4. Network shares and offline folders
- [x] 4.1 Network shares detected with statfs (macOS, Linux; Windows UNC), polled every 5 minutes
- [x] 4.2 Bounded probe, one blocking call per folder, one listing per volume, offline back-off; "Scan now" retries
- [x] 4.3 The library status shows "Offline: can't reach …"

## 5. Finished downloads
- [x] 5.1 Import indexes only the folders it touched (`scan_dirs`), with a test
