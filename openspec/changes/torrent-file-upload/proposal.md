## Why
Admins can add a torrent from a magnet link or a `.torrent` URL, but not from a `.torrent` file they already have on their computer (from a private tracker's page, an email, a friend).

## What Changes
- `POST /api/v1/downloads/torrent` takes the raw bytes of a `.torrent` file (up to 10 MB) and starts the download, like `POST /api/v1/downloads`.
- The download remembers a magnet link built from the file (its hash, name and trackers), so a download not yet handed to the engine still resumes after a restart.
- The Downloads page gets an "Upload .torrent" button next to Add. After the upload, it asks where the files go, as it does for a pasted link.

## Capabilities
### Modified Capabilities
- `downloads`: torrents can also be added from an uploaded `.torrent` file.

## Impact
- Server: `api/downloads.rs` (new endpoint), `acquire/torrents.rs` (magnet from a torrent file), `api/mod.rs` (route with a 10 MB body limit), OpenAPI and `packages/api-client`.
- Web: `pages/server/[key]/downloads.tsx`.
