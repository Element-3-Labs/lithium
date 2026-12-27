## Why

People who keep Plex next to Lithium (Plex reading the same library folders) have to wait for Plex's periodic scan, or start one by hand, before a title Lithium just downloaded shows up there. Lithium already holds a signed-in connection to the server's Plex, so it can tell Plex to look at the folders it just changed. This follows PRD FR-7/FR-8 (a finished download is imported and "the library is updated") to the Plex library people still use.

## What Changes

- After a download is imported (FR-11), Lithium asks the server's Plex connection to rescan the folders the import touched: the new files' folders and those of files an upgrade replaced.
- Each folder is scanned on its own (a partial scan by path) in the Plex library whose folder holds it. When no Plex library folder holds it (Plex sees the files under other paths, e.g. in a container), Lithium rescans every Plex library of the same kind (movies, shows or music) in full.
- A new option on the Plex connection, **"Rescan Plex after each download"**, on by default, including for Plex connections made before this change. It shows in the Plex card of Server → Settings → Connections with the other options.
- The rescan never holds up or fails the import. When Plex refuses or can't be reached, the import still succeeds, and Lithium logs the reason.
- The website's automation page and the `/features/` catalog say that Lithium keeps Plex up to date.

## Non-goals

- A person's own Plex (from Watch history) is never asked to rescan: it may be a friend's server that doesn't hold these files.
- No rescan for files added by "Import media", moved between libraries, or deleted in Lithium. Plex's own periodic scan picks those up.
- No path mapping setting. When paths differ, the full rescan of the matching libraries does the job.
- Jellyfin, Emby and other media servers.

## Capabilities

### New Capabilities

### Modified Capabilities
- `connections`: a new requirement: the server's Plex connection rescans the touched folders after each imported download, behind an option that is on by default.

## Impact

- Server: `connections/plex.rs` (the new `rescan` option and the requests to Plex's `/library/sections` and `/library/sections/{key}/refresh`), `acquire/import.rs` (`finish` hands the touched folders to the rescan, without waiting for it).
- Web: the Plex card in `pages/server/[key]/settings/connections.tsx` gets one more switch. The other platform apps show the same web page, and the Apple TV app has no connection settings.
- Tests: a server test in `tests/it/connections.rs` against a stub Plex, and a new e2e script `apps/web/tests/e2e/plex-rescan.mjs`.
- Site: `apps/site/src/data/catalog.ts` and `apps/site/src/content/features/automation.yaml`.
- API: no new endpoint. The option travels in the connection's existing `options`.
