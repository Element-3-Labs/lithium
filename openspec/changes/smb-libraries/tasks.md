# Tasks

Assumes credentials stored per folder (design, open question 1). Phase 2 (writing to shares) is groups 9–10, after phase 1 ships.

## 1. Share addresses and secrets

- [ ] 1.1 Add `smb2 = "=0.43.2"` (tokio feature) and `chacha20poly1305` (exact version) to the server. Verify: `cargo build`, and clippy stays clean.
- [ ] 1.2 `ShareAddr::parse`/`Display` for `smb://host[:port]/share[/path]`: normalises separators and the trailing slash, defaults to port 445, refuses empty host or share. Verify: unit tests for IPv4, a name, a port, a path, the trailing slash, spaces and percent-encoding, and bad input.
- [ ] 1.3 Secrets: `<data dir>/secrets.key` (32 random bytes, 0600, created on first use), `seal`/`open` with ChaCha20-Poly1305 and a random nonce, and a token HMAC key derived from it. Verify: unit tests for a round-trip, a tampered value refused, a missing key giving "needs password again", and the file mode.
- [ ] 1.4 Migration: `library_folders.username`, `domain`, `secret`, `allow_guest` (nullable). Verify: migration test on an existing database, with local folders unchanged.

## 2. Connection pool and sources

- [ ] 2.1 `smb::Pool`: one client and tree per (host, port, share, username, domain); 10 s connect and 30 s response timeouts; reconnect once on a dropped connection; 16-reader semaphore; idle close after 10 minutes. Verify: integration test (task 8.1), where a paused server gives an error within the deadline and a resumed one reconnects.
- [ ] 2.2 `Source::from_path`: local or share, with `stat`, `list_dir`, `read_range`, `read_small(limit)`, `open_reader`. Verify: unit tests for local paths; integration tests for shares.
- [ ] 2.3 Turn the `faster-scans` folder probe into `Source::stat` (still bounded, one call in flight per folder). Verify: the existing offline-folder tests pass, plus a share variant.

## 3. Libraries API

- [ ] 3.1 Library folders accept `{ path }` or `{ path: "smb://…", username, password?, domain?, allow_guest? }`; check reachability on create and update (`400` with the reason); a missing `password` keeps the stored one. Verify: integration tests for create, a wrong password (`400`), and renaming without the password.
- [ ] 3.2 Responses show `username`, `domain`, `allow_guest` and `password_set`, and never the password. Verify: a test that greps the JSON for the password.
- [ ] 3.3 `POST /api/v1/libraries/test-folder` (admins, 10 s, never stores anything) answers `ok` with the root's entry count, or a reason. Verify: tests for each reason against the Samba container (unknown host, refused, bad sign-in, missing share or path, timeout through a paused container).
- [ ] 3.4 The folder picker browses shares: a server's shares, and a folder's subfolders down to the share root. Verify: integration test.
- [ ] 3.5 Moving a folder to a share: editing a folder's path to a reachable share rewrites `media_files` and the other stored paths by prefix in one transaction, then scans. Verify: test where items and watch history keep their ids after the move.
- [ ] 3.6 `pnpm generate` and api-client types. Verify: web typecheck.

## 4. Scanning shares

- [ ] 4.1 A share version of `walk()` returning the same entries, side files and folder dates; listings run one at a time per share. Verify: a quick or deep scan of the 5,000-file Samba fixture gives the same items as the same tree scanned locally.
- [ ] 4.2 Watch share folders with SMB notifications, through the debounce into a targeted scan; on error, poll and retry the watch with backoff. Verify: a file written through a second SMB client appears within about 10 s; the watch's failure leaves polling in place.
- [ ] 4.3 Side files (posters, NFO, subtitles) and the OpenSubtitles hash through `Source`. Verify: tests with a share fixture holding `poster.jpg`, `movie.nfo` and `.srt`, plus a hash equal to the local file's.

## 5. Playback and media tools

- [ ] 5.1 Direct streaming of share files in `api/stream.rs`: ranges, `416`, `HEAD`, `ETag`. Verify: the existing streaming tests run against a share-backed file.
- [ ] 5.2 Loopback listener `127.0.0.1:<random>` with `GET /smb/{file_id}?t=` (HMAC token bound to the file, 24 h). Verify: tests where a wrong or expired token or another file id is refused, and a range works.
- [ ] 5.3 ffmpeg and ffprobe inputs for share files use the loopback URL with `-seekable 1 -reconnect 1 -reconnect_on_network_error 1`, in `playback/command.rs`, `analysis.rs`, `metadata/images.rs` and the media-info probe. Verify: integration test that transcodes and seeks a share-backed file, and makes a thumbnail; no credentials appear in logs (a log capture assertion).

## 6. Read-only phase 1

- [ ] 6.1 Organizing refuses share folders with `409` and a message. Verify: API test, and nothing written to the share (the fixture's checksum is unchanged).
- [ ] 6.2 Imports skip libraries without a local folder and say why on the download. Verify: an `acquire` test.
- [ ] 6.3 Artwork and NFO writes for share folders go to Lithium's storage only. Verify: test where the share fixture is unchanged after the artwork pass.

## 7. Web

- [ ] 7.1 `LibraryFields`: each folder row has a "Local folder / Network share" choice (`Choice`), and Network share has address, username and password fields ("saved" when `password_set`) plus **Test connection** showing the reason; the domain and guest access sit behind Advanced; D-pad usable. Verify: e2e against 18802 and the Samba container (Chrome).
- [ ] 7.2 `FolderPicker` in share mode lists shares, then folders. Verify: e2e.
- [ ] 7.3 "Lithium only reads network shares for now" in the dialog, and organize turned off with the reason for share libraries; `LibraryStatus` shows share errors in plain words. Verify: e2e and screenshots.

## 8. Tests and CI

- [ ] 8.1 A Samba fixture for integration tests (`tests/it/smb.rs`): it starts `servercontainers/samba:smbd-only-a3.24.1-s4.23.8-r0` through Docker on a free port, with signing required, a user and a 5,000-file tree plus a media sample. Tests are skipped, with a printed note, when Docker isn't there or `LITHIUM_SMB_TESTS` is unset. Verify: `cargo nextest run -E 'test(/^smb::/)'` passes locally.
- [ ] 8.2 A CI job running the SMB tests with Docker. Verify: the workflow is green on a branch.
- [ ] 8.3 Docs: setting up a share library, what's stored and where (`secrets.key`), read-only for now. Verify: review.

## 9. Phase 2: imports into share libraries

- [ ] 9.1 Copy a finished download into a share folder with `write_file_pipelined` / `rename` (temporary name, then rename), checking the size afterwards; then a targeted scan. Verify: integration test, including a server paused mid-copy, which leaves no partial file under the final name.

## 10. Phase 2: organize and artwork on shares

- [ ] 10.1 Organize moves and renames within a share (SMB rename), with undo. Verify: integration tests that mirror the local organize tests.
- [ ] 10.2 Artwork and NFO written next to media on shares, when the library asks for it. Verify: integration test.
