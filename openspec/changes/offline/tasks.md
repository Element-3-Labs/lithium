# Tasks

## 1. Server
- [x] 1.1 Offline manifests for items and playlists (rights, keep-N, snapshots, token URLs), with tests
- [x] 1.2 Offline jobs: remux or transcode once to a shared MP4 cache, progress, reaper, with a test on a clip
- [x] 1.3 Progress with `played_at` / `played_seconds`, with a test

## 2. Web core (browser)
- [x] 2.1 Catalog (IndexedDB) and the OPFS store
- [x] 2.2 Sync engine (pure diff + runner), unit tests
- [x] 2.3 Player plays local copies; offline progress queue and replay
- [ ] 2.4 Offline toggle (title pages, playlists, menus), Offline page, tile badge, settings
- [ ] 2.5 e2e offline.mjs (mark, wait, stop the server, play from local, progress syncs)

## 3. Desktop
- [ ] 3.1 Tauri offline commands and the asset protocol scope; the store backend; manual test on the Mac app

## 4. Android
- [ ] 4.1 Native OfflinePlugin, ExoPlayer local files, Wi-Fi only; manual test

## 5. Offline mode
- [ ] 5.1 "You're offline" shell and read-only title pages from snapshots
