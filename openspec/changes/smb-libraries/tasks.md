# Tasks

Credentials live in a shares list reused by libraries, and writes come with this change (decided with the user).

## 1. Share addresses and secrets

- [x] 1.1 Add `smb2 = "=0.43.2"` (tokio) and `chacha20poly1305 = "=0.11.0"`. Verify: `cargo build`, clippy clean.
- [x] 1.2 `share::Addr::parse`/`Display` for `smb://host[:port]/share[/path]`: separators and trailing slash normalised, port 445 by default, empty host or share refused, `.`/`..` segments refused, `%` and spaces kept as written. Verify: unit test (IPv4, IPv6, name, port, path, trailing slash, spaces, `%`, bad input).
- [x] 1.3 Secrets: `<data dir>/secrets.key` (32 random bytes, 0600, created on first use), `seal`/`open` (ChaCha20-Poly1305, random nonce), HMAC-SHA256 tokens from a derived key. Verify: unit tests (round-trip, tampered value refused, key gone refused, file mode, RFC 4231 vector).
- [x] 1.4 Migration `0038_network_shares.sql`: the `network_shares` table, unique by address. Verify: the migration tests.

## 2. Connections and file access

- [x] 2.1 `share::Shares`: one session per share (10 s connect, 30 s response, auto-reconnect, one retry on a dropped connection), 16 readers per share, idle sessions closed after 10 minutes. Verify: Samba test with the server paused mid-scan.
- [x] 2.2 One set of file operations for local and share paths (`stat`, `list`, `read`, `reader`, `write`, `copy_in`, `rename`, `remove`, `remove_dir`, `create_dir_all`, `watch`, `input`), plus `share::Blocking` (with `Read + Seek`) for blocking threads. Verify: unit test for local writes; Samba tests for shares.
- [x] 2.3 The scanner's folder probe reaches shares through the connection, bounded by the test deadline. Verify: the offline-folder Samba test, and the existing local offline tests.

## 3. Shares and libraries API

- [x] 3.1 `/api/v1/network-shares` list, add, change, remove: sign-in checked before saving (`400` with the reason), `409` for a duplicate or a share in use, a changed sign-in reconnects its libraries, a new address moves their folders. Verify: Samba test (wrong password refused, nothing stored).
- [x] 3.2 Responses show `password_set`, never the password; the stored value is encrypted. Verify: Samba test greps the list and the database for the password.
- [x] 3.3 `POST /api/v1/network-shares/test`: a share, a folder, or a server's shares, within 10 s, with a reason on failure; stores nothing. Verify: Samba test (share, server's shares, missing folder).
- [x] 3.4 `GET /api/v1/network-shares/{id}/folders`: subfolders and parent, no climbing out. Verify: Samba test (root, `../etc` refused).
- [x] 3.5 Library folders may be on a listed share (checked within 10 s); replacing one folder with another moves the stored paths by prefix (files, track keys, local artwork and NFO, written and imported files), keeping item ids. Verify: Samba test moving a mounted folder onto its share.
- [x] 3.6 `pnpm generate` and api-client types. Verify: web typecheck.

## 4. Scanning shares

- [x] 4.1 The walk reads through `share::Blocking`, the same for shares and local folders (quick scans, folder dates, side files); an unreadable entry keeps its item. Verify: Samba scan test (hidden folders skipped, poster found, a file added on the NAS found by a quick scan) and the existing scan tests.
- [x] 4.2 SMB change notifications per share folder, debounced into a quick scan; on error, polling and retries with backoff. Verify: Samba test where another client's file arrives within 15 s.
- [x] 4.3 Music tags, NFO files, embedded covers, external subtitles and the OpenSubtitles hash read through the shares. Verify: existing unit tests (with the shared adapter) and the Samba tests.

## 5. Playback and media tools

- [x] 5.1 Direct streaming and direct-play sessions serve ranges from shares. Verify: Samba test (`206`, exact bytes).
- [x] 5.2 Loopback listener `127.0.0.1:<random>` with `GET /smb?e=&t=&p=` (HMAC token bound to the path, 24 h). Verify: Samba test (range works, forged token and another path refused, no credentials in the address).
- [x] 5.3 ffmpeg and ffprobe read share files through it: media info, transcoding, subtitle extraction, preview thumbnails, analysis, episode frames. Verify: Samba test (media info and an HLS conversion from the share).

## 6. Writes to shares

- [x] 6.1 Imports copy finished downloads onto shares under a temporary name, check the size, then rename; older versions removed only when unchanged. Verify: Samba test (copy, source kept; server paused mid-copy leaves nothing under the final name).
- [x] 6.2 Organize moves and renames on shares, and undoes. Verify: Samba test (preview changes nothing, apply, undo back to the start).
- [x] 6.3 Artwork and NFO files written next to the media through a temporary name, only over Lithium's own unchanged files. Verify: Samba test (written, replaced, owner's file left alone).

## 7. Web

- [x] 7.1 "Network shares" settings page: list, add, edit, remove (disabled while used), Test connection with the reason, "Use <share>" when only the server was given; name and domain under Advanced. Verify: e2e (Chrome) and a screenshot.
- [x] 7.2 Folder picker (library dialog) browses this server's folders or a share; share folders labelled "· on <share> (network share)"; a hint links to Network shares. Verify: e2e (Chrome).
- [x] 7.3 Unit tests for the test-result wording and share folder detection. Verify: vitest.

## 8. Tests, CI and docs

- [x] 8.1 Samba fixture (`tests/it/smb.rs`, pinned image, this user's uid), skipped with a note without `LITHIUM_SMB_TESTS` or Docker. Verify: `LITHIUM_SMB_TESTS=1 cargo nextest run -E 'test(/^smb::/)'` passes locally.
- [x] 8.2 CI pulls the Samba image and runs the suite with `LITHIUM_SMB_TESTS=1`. Verify: the workflow on a branch (not run yet).
- [x] 8.3 Docs: `docs/architecture/network-shares.md` (setup, what's stored and where, writes, limits).
