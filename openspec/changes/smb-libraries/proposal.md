## Why
Libraries on a network share only work when the share is mounted on the server's machine by its operating system. That breaks in three ways:
- the mount needs someone signed in (macOS), or admin rights (Linux, Docker, NAS installs);
- the mount can disappear without the server knowing;
- a share that stops answering left server threads stuck in the kernel (the `/Volumes/Walter` incident). `faster-scans` stops scans from piling up there, but playback, artwork and media-info reads still go through the kernel's mount.

Letting the server connect to the share itself fixes all three. An admin types `smb://host/share/path` and a username and password. Every call to the share has a deadline, and a dropped connection is reopened.

## What Changes
- **Network shares list** (decided with the user): the server settings get a "Network shares" page. Each share has an address `smb://host[:port]/share`, a username, a password and, under Advanced, a name and a domain. **Test connection** tries them (an address with only the server lists its shares).
  - The password is encrypted at rest, never returned by the API (only `password_set`), and can only be replaced, never read back.
  - Libraries reuse the shares: changing a share's sign-in reconnects every library on it, and a share libraries use can't be removed (`409`).
- **Library folders:** a folder is either a local absolute path, as now, or a folder on a listed share, `smb://host[:port]/share/path`. The folder picker browses "This server's folders" or a share.
- **Scans:** a share folder is walked through the server's own SMB connection.
  - Same quick and deep scans and Offline handling as local folders (`faster-scans`).
  - Changes made through SMB arrive live through SMB change notifications, where the server sends them. Polling every 5 minutes covers the rest (e.g. changes made on the NAS itself).
- **Playback and everything that reads media:** direct play, transcoding, thumbnails, media info, intro detection, subtitle hashing, and reading artwork, NFO and subtitle files that sit next to the media. They all work on share folders: byte reads go through the SMB connection, and ffmpeg and ffprobe read through a loopback-only, token-protected HTTP endpoint that serves byte ranges.
- **Writes now** (decided with the user, instead of a later phase): finished downloads are imported into share libraries, organize moves and renames files on shares (with undo), and artwork and NFO files are written next to the media. Every write goes to a hidden temporary name, is checked, then renamed into place; a failed write never loses data.
- **Connections:** one connection per share and per set of credentials. Each request times out after a deadline, a dropped connection is reopened, and the number of open file readers is capped.

## Capabilities
### New Capabilities
- `smb-shares`: the network shares list, credentials and their storage, Test connection, browsing a share, connections and timeouts, safe writes.

### Modified Capabilities
- `libraries`: a library folder may be a share URL; validation; the folder picker for shares.
- `library-scanning`: share folders are scanned through the SMB connection, with SMB change notifications.
- `streaming`: direct play and transcoding of files on share folders.

## Impact
- **Server:**
  - a new `smb` module (the client pool, walk, reads, watch, and the loopback range endpoint);
  - `library/scan.rs` (walk and watch for share folders);
  - `api/shares.rs` (the shares list, Test connection, browsing a share), `api/libraries.rs` (share folders, moving a folder onto a share);
  - `api/stream.rs` (ranges from SMB);
  - `playback/command.rs`, `analysis.rs`, `metadata/images.rs` (ffmpeg input URL);
  - `library/local.rs`, `metadata/nfo.rs`, `subtitles/*` (side-file reads);
  - `library/organize.rs`, `acquire/import.rs`, `library/artwork.rs` (writes through the share).
- **Migration:** `0038_network_shares.sql` adds the `network_shares` table (address, username, domain, encrypted password).
- **Dependencies:** `smb2` (pure Rust, MIT OR Apache-2.0, no C library) and `chacha20poly1305` (RustCrypto) for the stored passwords.
- **Data dir:** a new `secrets.key` (32 random bytes, mode 0600) is created on first use.
- **Web:** a "Network shares" settings page, `FolderPicker` (browse a share), `LibraryFields` (share folder labels and a hint).
- **CI:** a gated integration test against a Samba container.
