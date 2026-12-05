## Why
The download client covers the basics; admins still babysit it: toggling speed limits by hand, dropping files into the app, watching the disk, clearing finished rows, and checking on stuck downloads. The desktop app can't take magnet links from a browser, music downloads can't be played, and the list lacks multi-select and live speed history.

## What Changes
- **Speed schedule**: a weekly hour grid, like Synology Download Station: each hour runs at full speed, limited, or with no transfer.
- **Watch folder**: .torrent files saved in a chosen folder are added on their own (no library), then renamed `.added`.
- **Low-disk guard**: downloads wait while free space is under a threshold (default 5 GB); seeding continues.
- **Auto-remove when done**: a download that reached its seed goal and is in a library leaves the list (files kept).
- **Open magnet links** in the desktop app (it registers as the `magnet:` handler).
- **Show in Finder** for a download's folder, in the desktop app with a local server.
- **Play music downloads**: audio files play like videos, with a track picker.
- **Stalled and failed alerts**: a download with no peers and no progress for 30 minutes is marked stalled and notifies; so does a failure.
- **Speed graph** in the summary bar, **multi-select** with bulk actions, and **add trackers** to a download.

## Capabilities
### Modified Capabilities
- `downloads`: automation settings, desktop integration, audio playback, alerts, list tools.

## Impact
- Server: `acquire/torrents.rs`, `api/downloads.rs`, `acquire/streaming.rs`, a migration (`stalled_since`, `extra_trackers`).
- Web: Downloads page, Download settings, details popover, `SystemNotifications`.
- Desktop: `tauri-plugin-deep-link`, `tauri-plugin-single-instance`, `tauri-plugin-opener`.
