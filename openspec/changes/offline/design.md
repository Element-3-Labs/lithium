# Design

## Context
- **Today:**
  - `media_downloads` gives a 10-minute link to an original or a ZIP, and the app never stores it.
  - `MediaPlayer.open()` always asks the server for a session; its `direct` branch takes any URL.
  - Progress is `PUT /items/{id}/progress` every 10 s, and the server stamps time with its own clock.
- **Storage:** no platform stores files yet. Tauri has no filesystem access, Capacitor has no Filesystem plugin, and the web has no IndexedDB or OPFS.

## Goals / Non-Goals
**Goals:** desktop, Android and web; per-download quality; synced titles; progress that survives the flight.

**Non-Goals:** Apple TV, torrents, background downloads with the app closed.

## Decisions
- **Device-side selection.** What a device keeps is its own: a catalog in IndexedDB (roots, leaves, item snapshots, artwork blobs, states). The server is stateless here: it answers manifests and serves files.
- **Manifests reuse download rules** (`can_download`, `visible_item`, the age filter, `allow_downloads`) and its token links (`media_downloads`), so a download resumes with byte ranges (`serve_original`).
- **Copies.** The manifest takes the device's capabilities and the playback decision (direct, remux or transcode) per leaf.
  - Remux and transcode are **offline jobs**: one FFmpeg pass to a faststart MP4 in `data/offline-cache/<file>-<quality>.mp4`, keyed so devices share it.
  - Their progress is in memory, and a reaper removes copies unused for 7 days.
  - The ffmpeg arguments come from the transcoder's builders.
- **One storage interface** (`lib/offline/store.ts`), with three backends:
  - Tauri commands (stream with Range into `app_data_dir/offline`, the asset protocol scoped to it);
  - an Android native plugin (files in the app's external files dir, `convertFileSrc`);
  - OPFS (stream writes, `getFile()` + object URL), asking for persistent storage.
- **Sync engine.** A pure `diff(manifest, catalog)` gives downloads and removals; a runner applies them one video at a time (a few tracks at a time), polls jobs, and respects the space limit.
  - It runs at start, every 15 minutes, on library events, and when a root is marked.
- **Player.** `open()` checks the catalog first: a ready copy becomes a synthetic `direct` session with the local URL, and no server session is made or deleted. Android's native player gets the file URI.
- **Progress.** Offline reports collapse to the last position per item, plus seconds played and `played_at`. They're replayed on reconnect. The server accepts `played_at` / `played_seconds` (clamped) for history and play time.
- **Migration** `0048_offline` only if the history needs a column for client time (check `plays`); the copy cache lives on disk.

## Risks / Trade-offs
- **Browser quotas:** OPFS quotas and eviction vary; the page warns, and the desktop app suits large movies.
- **Conversion time:** long for 4K; shared and shown with progress.
- **Rights changes:** they apply at the next sync, not instantly while offline (acceptable: the person had the right when downloading).
