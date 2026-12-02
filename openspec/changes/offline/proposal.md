# Proposal

## Why
People want to watch and listen without a network (a plane, a train). Lithium only streams, and the media-downloads feature hands the browser a file it never sees again. Offline playback inside the apps was a non-goal there. This change adds it (FR-13 client API, FR-15 multi-user state, PRD §8.5 offline-tolerant).

## What Changes
- **"Available offline"** for movies, shows, seasons, artists, albums, tracks and playlists, per device.
  - Videos get a quality: original, 1080p or 720p.
  - Shows can keep only the next N unwatched episodes (5 by default).
- **Kept in sync** while the app is open and online: new episodes and tracks download, removed ones and titles the person may no longer download are deleted.
- **Played from the device's disk**, online or not, with no server session.
- **Progress made offline** is queued and sent on reconnect, with the time it was played (`played_at`).
- **Server:**
  - offline manifests (what to download, with links and metadata snapshots);
  - offline jobs that remux or convert a file once into a browser-playable MP4, shared across devices;
  - progress with `played_at`.
- **Storage per platform:**
  - desktop app: a folder in its app data, via Tauri commands and the asset protocol;
  - Android: a native plugin;
  - web browsers: OPFS.
- **UI:** the toggle on title pages, playlists and menus; an "Offline" page (works without the server); an "Offline" tile badge; Settings → This device → Offline (quality, space limit, Wi-Fi only on Android).

## Capabilities

### New Capabilities
- `offline`: keeping titles and playlists on a device, syncing them, playing them from the device, and sending progress made offline.

### Modified Capabilities
- None.

## Non-goals
- Apple TV.
- Torrent-streamed titles.
- Sharing copies between devices.
- Encrypting local files.
- Downloading while the app is closed.
