## Context
Library folders are local paths today. A network share works only if the OS mounts it. Every part of the server opens media by path:
- the scanner walks with `std::fs`;
- `api/stream.rs` serves byte ranges from a `File`;
- ffmpeg and ffprobe get `-i <path>` in `playback/command.rs`, `analysis.rs` and `metadata/images.rs`;
- side files (posters, NFO, subtitles) are read in `library/local.rs`, `metadata/nfo.rs` and `subtitles/*`;
- organizing and imports write in `library/organize.rs` and `acquire/import.rs`.

`faster-scans` (c08b39e) added quick and deep scans, stored folder dates (`scan_dirs`), offline folders with a 5 s probe, and polling network shares every 5 minutes. This change reuses all of it.

## Spike (2026-12-01)
The candidates were tested against Samba 4.23.8 (`servercontainers/samba:smbd-only-a3.24.1-s4.23.8-r0`, Docker on this Mac, loopback). The test share held 5,000 files in 601 folders and one 200 MB file.

| | `smb2` 0.43.2 | `smb` 0.12.1 | `pavao` 0.3.1 |
|---|---|---|---|
| Kind | pure Rust | pure Rust | bindings to libsmbclient (C) |
| License | MIT OR Apache-2.0 | MIT | MIT, but links GPLv3 libsmbclient |
| Last release | 2026-11-28, frequent | 2026-09-20 | 2026-09-02 |
| Connect + share | 39 ms | 47 ms | not built |
| Recursive list, 5,000 files, sizes + mtimes | 0.31 s | 0.31–0.36 s | — |
| First + last 64 KiB (subtitle hash) | 0.8 ms | — | — |
| 200 MB, sequential 4 MiB `read_at` | 983 MB/s | **hung** (4 MiB reads never returned; 1 MiB reads: 985 MB/s) | — |
| 200 MB, pipelined read | 1,995 MB/s | — | — |
| Write, rename, stat, delete | yes | (not tried) | — |
| Change notifications | yes; recursive, an event within ~1 s for a write by another SMB client. Not for files created directly on the server's disk (Samba in the container has no kernel notify) | API present, not tried | — |
| Server paused mid-read | error after ~15 s of silence, then reconnected in 48 ms | error after 5 s (`ReceiveNextMessage`), but the process didn't exit | — |
| Server killed mid-read | "Disconnected" at once, reconnected in 40 ms | — | — |
| Clean release build of the spike | ~17 s | ~41 s | needs libsmbclient headers (brew samba / apt libsmbclient-dev), or a vendored build of Samba |
| Spike binary (with tokio) | 3.3 MB | 7.9 MB | — |

**Choice: `smb2`, pinned to an exact version** (`=0.43.2`; it's pre-1.0 and moves quickly). It's the fastest on big reads thanks to pipelining, which matters on a real LAN with latency. It has a positioned-read API built for many concurrent readers on one session, configurable connect and response timeouts that worked, reconnects, CHANGE_NOTIFY, writes for phase 2, no C dependency (cross-compiles for ARM NAS and Docker images), a permissive license and active maintenance. `smb` was set aside for the 4 MiB read hang and its larger build. `pavao` brings a C library that would have to be installed or built per platform.

Not measured: a real NAS over Wi-Fi or gigabit (loopback hides latency), Synology/QNAP/Windows servers, and Kerberos.

## Goals / Non-Goals
**Goals:** share folders work with only an address and credentials; every call to a share has a deadline; all reads work (scan, play, transcode, thumbnails, analysis, subtitle hash, side files); secrets are kept private; the UI is simple by default.

**Non-goals (phase 1):** writing to shares (organize, imports into share libraries, artwork or NFO written next to media); Kerberos or domain-joined sign-in; DFS beyond what the crate resolves by itself; NFS or WebDAV.

## Decisions
1. **Folder addresses stay in `library_folders.path`.** A share folder's path is its normalised `smb://host[:port]/share/path`. A media file's path is the folder's address plus its relative path, so `media_files.path` keeps meaning "where this file lives", and the existing unique keys and lookups don't change. One helper turns a path string into a `Source::Local(PathBuf)` or a `Source::Share(ShareAddr, rel)`; every consumer asks it instead of calling `std::fs`.
2. **Credentials live on the folder.** A migration adds `library_folders.username`, `domain`, `secret` and `allow_guest`. Folders that point to the same share with the same username share one connection. Per-folder credentials keep libraries independent: one admin can set up Movies with a read-only account, another sets up Music.
3. **Encryption at rest:** ChaCha20-Poly1305 (`chacha20poly1305`, RustCrypto, pure Rust). A random 96-bit nonce is used per value, and `secret` is stored as `base64(nonce || ciphertext)`. The key is 32 random bytes in `<data dir>/secrets.key`, created on first use with mode 0600.
   - Why not the server identity key: that's a signing key with another purpose. Mixing them would tie a password leak to identity rotation, and the reverse.
   - What this protects: the database on its own (backups, a `lithium.db` shared in a bug report). It doesn't protect a copy of the whole data folder; that limit is written in the docs.
   - **API:** like indexers (`api_key_set`), a folder reports `password_set`. A `password` field in a request replaces the stored one; leaving it out keeps it.
4. **Connection pool:** a map `(host, port, share, username, domain)` → one `smb2::SmbClient` plus its `Tree`, behind an async mutex for control calls (list, stat, open). Positioned reads go through `FileReader`s, which are `'static` and run concurrently over the one session. A semaphore allows 16 open readers per share.
   - **Config:** connect timeout 10 s; `response_timeout` 30 s (sized for a NAS waking its disks); auto-reconnect on.
   - **Idle:** a connection unused for 10 minutes is closed.
   - **Folder probe:** the `faster-scans` probe becomes "stat the folder through its source". For shares it is bounded by these timeouts instead of `spawn_blocking`.
5. **Walking a share:** `walk()` gets a share version that returns the same `(path, size, mtime)` entries, side files and folder dates, so the diff, quick scans (`scan_dirs`) and imports stay as they are. Listings run one folder at a time per share (the crate pipelines within each request).
6. **Watching:** each share folder runs a recursive `watch()` task. Its events are mapped to their parent folders and go through the existing debounce into a targeted scan (the path `faster-scans` added for imports). An error ends the watch; the folder falls back to the 5-minute quick scans and the watch is retried with backoff. Notifications don't cover changes made on the NAS itself, so polling stays for every share.
7. **Media tools read through loopback HTTP.**
   - A second listener on `127.0.0.1:<random port>` serves `GET /smb/{file_id}?t=<token>` with ranges. It isn't on the public listener, so a reverse proxy on the same host can't reach it.
   - The token is `HMAC-SHA256(key derived from secrets.key, file_id || expiry)`, valid for 24 h.
   - ffmpeg and ffprobe get `http://127.0.0.1:<port>/smb/<id>?t=…` with `-seekable 1 -reconnect 1 -reconnect_on_network_error 1`; `-ss` before `-i` keeps seeking by range.
   - Paths and credentials never reach a command line or a log.
   - Direct streaming (`/files/{id}/stream`) reads the share in-process: it opens a `FileReader` and serves ranges in 1 MiB `read_at` pieces.
8. **Side files and hashing:** reading posters, NFO and subtitle files next to the media goes through `Source::read_small(limit = 16 MiB)`. The OpenSubtitles hash uses two 64 KiB `read_at`s.
9. **Read-only phase 1:** `library/organize.rs` refuses share folders (`409`). `acquire/import.rs` skips libraries without a local folder and says why on the download. Artwork and NFO writes always go to Lithium's own artwork storage for share folders. The library dialog shows "Lithium only reads network shares for now."
10. **UI** (`LibraryDialog` / `LibraryFields` / `FolderPicker` / `LibraryStatus`):
    - each folder row has a "Local folder / Network share" choice;
    - Network share shows the address, username and password fields (a password field reading "••••• saved" when `password_set`) and **Test connection**, which shows the reason on failure;
    - **Browse** opens the picker inside the share. The share list and folders come from the server, so a server address alone lists its shares;
    - Advanced reveals the domain and "Allow guest access"; the port lives in the URL;
    - dropdowns use `Choice`, D-pad works, and there are no success toasts.
11. **Moving an existing library onto SMB** (for the user's Claudy, today on `/Volumes/Walter/...`): editing a folder from `/Volumes/Walter/Medias/Movies` to `smb://192.168.1.252/Walter/Medias/Movies` rewrites the stored paths by prefix, in one transaction, when the new folder is reachable. Items, watch history and artwork stay; a scan then confirms. This avoids removing and re-adding every item.

## Risks / Trade-offs
- **Crate maturity:** `smb2` is pre-1.0 with frequent releases. *Mitigation:* pin the exact version; the gated Samba integration test runs in CI before any bump.
- **Server variety:** Synology, QNAP, Windows and macOS servers each have quirks (signing requirements, guest handling, dialects). *Mitigation:* Test connection reports the exact failure; the integration test runs Samba with signing required.
- **Notifications:** they miss changes made on the NAS itself. *Mitigation:* the 5-minute quick scans stay.
- **ffmpeg over HTTP:** it adds one hop; on loopback it's negligible (≥1 GB/s in the spike, against ≥10 MB/s for a high-bitrate 4K remux). Seeking is a few round-trips per seek.
- **Key next to the database:** encryption only protects the database copied on its own, and the docs say so.
- **Phase 1 is read-only:** a "share-only" library can't receive downloads until phase 2. The admin is told on the download and in the dialog.

## Migration Plan
- **Additive migration:** nullable columns on `library_folders`; existing local folders don't change. The key file is created on the first save of a share password.
- **Rollback:** older servers ignore the new columns, but would treat a `smb://` folder as a missing path. It stays offline, and its items are kept.

## Open Questions
- Should one share connection be defined once per server ("Network shares" settings) and reused by libraries, instead of per folder? Per folder is simpler for a first version; a shared list could come later.
- Phase 2 order: imports into share libraries first, which the user's downloads need, then organize, then artwork written next to media.
