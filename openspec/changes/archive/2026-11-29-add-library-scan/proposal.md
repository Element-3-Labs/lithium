# Proposal: add-library-scan

## Why

A media server is only useful once it knows what media exists. Users and accounts are in place (`add-auth-users`); this change lets the owner point Lithium at folders, organizes their files into movies, shows, seasons, episodes, artists, albums and tracks, keeps that index up to date, and controls who sees which library.

Implements PRD **FR-1** (libraries, scanning, rescans on change, filename parsing), **FR-3** for local folders (including mounted network shares), **W1** (libraries CRUD), the per-library access part of **FR-15/W3**, and supports **G6** (local libraries) and **G7** (choose a folder, done).

## What Changes

- **Libraries** with a type (Movies, TV Shows, Music, Other videos) and one or more folders. Admins create, rename, re-folder and delete them. Deleting a library never touches files on disk.
- **Per-library access:** owner and admins see every library; users see only the libraries they were granted.
- **Scanning:** walks the folders, recognizes media files by extension, parses names (title, year, season/episode, track) and music tags, and builds the item hierarchy. Scans are incremental (unchanged files are skipped), run on library creation, on request, when files change (filesystem watcher) and periodically for shares that don't report changes. A folder that is missing or unreadable never causes items to be deleted.
- **Scan events** on the event stream (started, finished, failed with counts).
- **Browsing API:** list a library's top-level items with search and paging, read an item with its files, list an item's children.
- **Folder picker API** for admins: list subfolders of a server path, so the web UI can offer a folder browser.

## Non-goals

- Metadata from online providers (posters, overviews, IDs): `add-metadata`.
- Media probing (codecs, duration) and playback: `add-direct-play`.
- Non-local sources (native SMB client, torrents, Usenet, addons): later milestones. Mounted shares work as local folders.
- Watch state, collections, playlists, absolute/daily episode numbering, multi-disc album handling beyond tags.

## Capabilities

### New Capabilities
- `libraries`: library and folder management, per-library access, folder picker.
- `library-scanning`: what files are recognized, how names and tags become items, when scans run, safety rules, scan events.
- `library-browsing`: listing, searching, paging and reading items and their files.

### Modified Capabilities
_None._

## Impact

- **Code:** `src/library/{mod,parse,scan}.rs`, `src/api/{libraries,items,filesystem}.rs`, migration `0003_libraries.sql`.
- **Dependencies:** walkdir, regex, lofty (audio tags), notify (filesystem events).
- **Runtime:** a background scanner task and one filesystem watcher per library folder.
