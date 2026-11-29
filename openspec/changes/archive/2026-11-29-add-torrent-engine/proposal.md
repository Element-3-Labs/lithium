# Proposal: add-torrent-engine

## Why

To acquire releases, Lithium needs a download client. PRD **FR-7** puts a torrent engine inside the server, so nothing else needs installing, with a Downloads view.

## What Changes

- **Engine:** embedded librqbit. It starts on first use, or at startup when downloads exist.
  - Torrents resume after a restart (librqbit's own persistence in the data folder).
  - It listens on a configurable port with UPnP, and uses DHT and trackers.
- **Downloads:**
  - Add a release from search (magnet or `.torrent` link, fetched by the server), or a magnet pasted by an admin.
  - List with progress, speeds, ETA, state and seeding ratio, live through events.
  - Pause, resume, and remove (optionally with the files).
- **Settings → Downloads:**
  - Downloads folder.
  - When to stop seeding: share ratio and/or time; 0 seeds forever, which private trackers often need.
  - Listening port.
  - Advanced: "only download through this network interface" (for VPN users). If that interface is missing, torrents stop instead of leaking.
- **Usenet:** releases from Newznab indexers are refused with a clear message until external clients arrive (M6).

## Non-goals

Torrent streaming (M4), importing finished downloads into libraries (`add-import-rename`), external clients (M6), per-torrent speed limits.

## Capabilities

### New Capabilities
- `downloads`: the embedded torrent engine and download management.
