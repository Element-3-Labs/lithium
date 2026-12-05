## Why
Admins can add a torrent from a magnet link or a `.torrent` URL, but not from a `.torrent` file they already have on their computer (from a private tracker's page, an email, a friend).

## What Changes
- `POST /api/v1/downloads/torrent` takes the raw bytes of a `.torrent` file (up to 10 MB) and starts the download, like `POST /api/v1/downloads`.
- The download remembers a magnet link built from the file (its hash, name and trackers), so a download not yet handed to the engine still resumes after a restart.
- `POST /api/v1/downloads/torrent/inspect` reads a `.torrent` file's name without adding it (`400` for a bad file, `409` for one already in the downloads); `POST /api/v1/downloads/torrent` takes the destination in its query (`library_id`, `kind`, `provider_id`, `season`, `episodes`).
- Nothing downloads before the admin confirms: a pasted link, an uploaded file or a dropped file first opens the "Add to a library" dialog. **Download** starts it into the chosen library, **Download without adding** starts it with none, and closing the dialog adds nothing.
- The Downloads page gets an "Upload .torrent" button next to Add.
- A `.torrent` file dropped anywhere in the app (an overlay covers the window while it's dragged) opens the Downloads page and its dialog. Admins only; the desktop app lets the page receive dropped files.

## Capabilities
### Modified Capabilities
- `downloads`: torrents can also be added from an uploaded `.torrent` file.

## Impact
- Server: `api/downloads.rs` (new endpoint), `acquire/torrents.rs` (magnet from a torrent file), `api/mod.rs` (route with a 10 MB body limit), OpenAPI and `packages/api-client`.
- Web: `pages/server/[key]/downloads.tsx`, `components/TorrentDrop.tsx` (in the default layout), `lib/torrentDrop.ts`.
- Desktop: `tauri.conf.json` (`dragDropEnabled: false`).
