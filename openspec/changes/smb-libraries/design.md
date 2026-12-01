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

**Non-goals:** Kerberos or domain-joined sign-in; DFS beyond what the crate resolves by itself (same server only); NFS or WebDAV; one share used with two accounts.

## Decisions
1. **Folder addresses stay in `library_folders.path`.** A share folder's path is its normalised `smb://host[:port]/share/path`, stored literally (never percent-decoded, so a name with `%` survives). A media file's path is the folder's address plus its relative path, so `media_files.path` keeps meaning "where this file lives", and the existing unique keys and lookups don't change. Path strings keep working with the scanner's lexical `Path` operations (`parent`, `join`, `starts_with`).
   - Every file operation goes through one `share::Shares` (in `AppState`, the scanner and the metadata agent): `stat`, `list`, `read`, `reader`, `write`, `copy_in`, `rename`, `remove`, `create_dir_all`, `watch`, and `input` for media tools. Each serves local paths with `std`/`tokio` and share paths through SMB, so callers don't branch.
   - Code already in a blocking thread (the walk, tag reading, NFO parsing, the subtitle hash, embedded covers) uses `share::Blocking`: the same calls, plus a `Read + Seek` over a share file read ahead in 256 KiB pieces.
2. **Credentials live in a shares list** (the user's choice): a `network_shares` table (migration `0038`) with the address (host, port, share), username, domain and the encrypted password, unique by address. A library folder finds its share by host, port and share name, so the folder keeps a plain path rather than a `share_id`: no change to `library_folders`, and every path resolves on its own. One share has one account (a share wanted with two accounts can be listed under two addresses, IP and name). Changing a share's sign-in drops its connection, so every library on it reconnects with the new details; a new address moves its library folders along (decision 11); a share libraries use can't be removed (`409`).
3. **Encryption at rest:** ChaCha20-Poly1305 (`chacha20poly1305`, RustCrypto, pure Rust). A random 96-bit nonce is used per value, and `secret` is stored as `base64(nonce || ciphertext)`. The key is 32 random bytes in `<data dir>/secrets.key`, created on first use with mode 0600.
   - Why not the server identity key: that's a signing key with another purpose. Mixing them would tie a password leak to identity rotation, and the reverse.
   - What this protects: the database on its own (backups, a `lithium.db` shared in a bug report). It doesn't protect a copy of the whole data folder; that limit is written in the docs.
   - **API:** like indexers (`api_key_set`), a share reports `password_set`. A `password` field in a request replaces the stored one; leaving it out keeps it; an empty one removes it.
4. **Connection pool:** a map from share id → one `smb2::SmbClient` plus its `Tree`, behind an async mutex for control calls (list, stat, open). Positioned reads go through `FileReader`s, which are `'static` and run concurrently over the one session. A semaphore allows 16 open readers per share.
   - **Config:** connect timeout 10 s; `response_timeout` 30 s (sized for a NAS waking its disks); auto-reconnect on.
   - **Idle:** a connection unused for 10 minutes, with no file open, is closed (checked every minute).
   - **Reconnect:** a call that meets a dropped connection or session drops it and runs once more on a fresh one.
   - **Folder probe:** the `faster-scans` probe becomes "stat the folder through its source". For shares it is bounded by these timeouts instead of `spawn_blocking`.
5. **Walking a share:** the one `walk()` reads through `share::Blocking`, so a share returns the same `(path, size, mtime)` entries, side files and folder dates, and the diff, quick scans (`scan_dirs`) and imports stay as they are. A folder's entries come with their own result, so an unreadable file still keeps its item. Listings run one share at a time (the share's root hashed into the scanner's per-volume lock).
6. **Watching:** each share folder runs a recursive `watch()` task. Each batch of events goes through the existing debounce into a quick scan of the library, which lists only the folders whose date changed. An error ends the watch; the folder falls back to the 5-minute quick scans and the watch is retried with backoff. Notifications don't cover changes made on the NAS itself, so polling stays for every share.
7. **Media tools read through loopback HTTP.**
   - A second listener on `127.0.0.1:<random port>` serves `GET /smb?e=<expiry>&t=<token>&p=<share path>` with ranges. It isn't on the public listener, so a reverse proxy on the same host can't reach it.
   - The token is `HMAC-SHA256(key derived from secrets.key, expiry || path)`, valid for 24 h and bound to that one path, so side files (external subtitles) work the same way without a database lookup.
   - ffmpeg and ffprobe get that address as their input (`Shares::input`); seeking uses HTTP ranges. shortcut: no extra `-reconnect` flags; a dropped read fails the conversion, which the player reports.
   - Paths and credentials never reach a command line or a log.
   - Direct streaming (`/files/{id}/stream`) reads the share in-process: it opens a `FileReader` and serves ranges in 1 MiB `read_at` pieces.
8. **Side files and hashing:** posters and backdrops next to the media are copied once per version into the server's image cache, then resized from there; NFO files (≤ 1 MiB), embedded album covers and the OpenSubtitles hash (two 64 KiB reads) go through `share::Blocking`.
9. **Writes now, safely** (the user's choice, instead of a read-only phase):
    - **Imports** of finished downloads into a share library copy the file (`copy_in`) to a hidden temporary name next to its destination, check the copy's size, then rename it into place; the download's own file is never touched, and a failure leaves nothing under the final name. Older versions are removed only when unchanged, as for local folders.
    - **Organize** moves and renames within a share (SMB rename, refusing an existing target), creates folders as needed, removes folders it emptied, and undoes like local runs. A case-only rename counts as the same file, as SMB servers ignore case.
    - **Artwork and NFO files** next to the media are written the same way (temporary name, then a replacing rename), only over files Lithium wrote and nobody changed.
    - shortcut: a copy is checked by size only, not by hash; a hash would read the whole file back over the network.
10. **UI:**
    - a **Network shares** settings page: the list (name, address, user, how many library folders use it), add and edit forms (address, username, password reading "Saved (hidden)" when `password_set`; name and domain under Advanced), **Test connection** with the reason on failure, and "Use <share>" buttons when an address named only the server; Remove is disabled while libraries use the share;
    - the **folder picker** (library dialog only) gets a *Where* choice: "This server's folders" or a share; the download folder picker stays local, as torrents write on this machine;
    - library folders on a share read "Movies · on media (network share)"; a hint under the picker links to Network shares;
    - dropdowns use `Choice`, D-pad works, and there are no success toasts.
11. **Moving an existing library onto SMB** (for the user's Claudy, today on `/Volumes/Walter/...`): editing a folder from `/Volumes/Walter/Medias/Movies` to `smb://192.168.1.252/Walter/Medias/Movies` rewrites the stored paths by prefix, in one transaction, when the new folder is reachable. Items, watch history and artwork stay; a scan then confirms. This avoids removing and re-adding every item.

## Risks / Trade-offs
- **Crate maturity:** `smb2` is pre-1.0 with frequent releases. *Mitigation:* pin the exact version; the gated Samba integration test runs in CI before any bump.
- **Server variety:** Synology, QNAP, Windows and macOS servers each have quirks (signing requirements, guest handling, dialects). *Mitigation:* Test connection reports the exact failure; the integration test runs Samba with signing required.
- **Notifications:** they miss changes made on the NAS itself. *Mitigation:* the 5-minute quick scans stay.
- **ffmpeg over HTTP:** it adds one hop; on loopback it's negligible (≥1 GB/s in the spike, against ≥10 MB/s for a high-bitrate 4K remux). Seeking is a few round-trips per seek.
- **Key next to the database:** encryption only protects the database copied on its own, and the docs say so.
- **Writes over the network:** a copy can fail midway (NAS asleep, Wi-Fi drop). *Mitigation:* temporary names and a size check before the rename; the source is kept; the integration test pauses the server mid-copy.

## Migration Plan
- **Additive migration:** a new `network_shares` table; existing local folders don't change. The key file is created on the first save of a share password.
- **Rollback:** older servers ignore the new columns, but would treat a `smb://` folder as a missing path. It stays offline, and its items are kept.

## Decisions taken with the user
- Credentials live in a shares list in the server settings, reused by libraries (not per folder).
- Writes come with this change: imports, then organize, then artwork and NFO files next to the media.
