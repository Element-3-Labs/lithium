## Why
Libraries on a network share only work when the share is mounted on the server's machine by its operating system. That breaks in three ways:
- the mount needs someone signed in (macOS), or admin rights (Linux, Docker, NAS installs);
- the mount can disappear without the server knowing;
- a share that stops answering left server threads stuck in the kernel (the `/Volumes/Walter` incident). `faster-scans` stops scans from piling up there, but playback, artwork and media-info reads still go through the kernel's mount.

Letting the server connect to the share itself fixes all three. An admin types `smb://host/share/path` and a username and password. Every call to the share has a deadline, and a dropped connection is reopened.

## What Changes
- **Library folders:** a folder is either a local absolute path, as now, or a network share `smb://host[:port]/share[/path]` (SMB 2/3).
  - Each share folder has its own username and password, plus an optional domain.
  - The password is encrypted at rest, never returned by the API (only `password_set`), and can only be replaced, never read back.
- **Add/edit library dialog:** a "Local folder / Network share" choice. Network share has fields for the URL, username and password, a **Test connection** button, and folder browsing inside the share. The domain, port and an "allow guest" option sit behind Advanced.
- **Scans:** a share folder is walked through the server's own SMB connection.
  - Same quick and deep scans and Offline handling as local folders (`faster-scans`).
  - Changes made through SMB arrive live through SMB change notifications, where the server sends them. Polling every 5 minutes covers the rest (e.g. changes made on the NAS itself).
- **Playback and everything that reads media:** direct play, transcoding, thumbnails, media info, intro detection, subtitle hashing, and reading artwork, NFO and subtitle files that sit next to the media. They all work on share folders: byte reads go through the SMB connection, and ffmpeg and ffprobe read through a loopback-only, token-protected HTTP endpoint that serves byte ranges.
- **Phase 1 is read-only:** the server never writes to a share. Organizing, importing finished downloads into a share library, and writing artwork or NFO files next to media are turned off for share folders, and the UI says why. Writing comes in phase 2, with its own tasks.
- **Connections:** one connection per share and per set of credentials. Each request times out after a deadline, a dropped connection is reopened, and the number of open file readers is capped.

## Capabilities
### New Capabilities
- `smb-shares`: share folder URLs, credentials and their storage, Test connection, browsing a share, connections and timeouts, read-only phase 1.

### Modified Capabilities
- `libraries`: a library folder may be a share URL; validation; the folder picker for shares.
- `library-scanning`: share folders are scanned through the SMB connection, with SMB change notifications.
- `streaming`: direct play and transcoding of files on share folders.

## Impact
- **Server:**
  - a new `smb` module (the client pool, walk, reads, watch, and the loopback range endpoint);
  - `library/scan.rs` (walk and watch for share folders);
  - `api/libraries.rs` (folders with credentials, Test connection);
  - `api/filesystem.rs` (browsing a share);
  - `api/stream.rs` (ranges from SMB);
  - `playback/command.rs`, `analysis.rs`, `metadata/images.rs` (ffmpeg input URL);
  - `library/local.rs`, `metadata/nfo.rs`, `subtitles/*` (side-file reads);
  - `library/organize.rs`, `acquire/import.rs` (refuse share destinations in phase 1).
- **Migration:** a new migration adds `library_folders.username`, `domain`, `secret` (the encrypted password) and `allow_guest`.
- **Dependencies:** `smb2` (pure Rust, MIT OR Apache-2.0, no C library) and `chacha20poly1305` (RustCrypto) for the stored passwords.
- **Data dir:** a new `secrets.key` (32 random bytes, mode 0600) is created on first use.
- **Web:** `LibraryDialog`, `LibraryFields`, `FolderPicker` and `LibraryStatus`, plus explanations wherever organizing is turned off.
- **CI:** a gated integration test against a Samba container.
