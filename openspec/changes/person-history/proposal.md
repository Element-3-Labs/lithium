## Why
The Overview showed Top viewers and the most watched titles, but not what one person played, on which device, or whether the server had to convert it (what Tautulli adds to Plex).

## What Changes
- Each play records its device (the name of the session that reported it) and how it played: `direct`, `remux` or `transcode`, the most converted seen during the play. Older plays have neither.
- `GET /api/v1/stats/people/{id}?before=` (admins): one person's plays, newest first, 100 at a time, each with its title, its show or album, when, seconds played, device and method.
- `GET /api/v1/stats/activity` also returns `top_devices`.
- The Overview's Activity tab: Top viewers link to each person's history; a new Top devices panel.
- A history page per person (`/server/<key>/people/<id>`), also opened from Users → History. Titles, shows and albums link to their pages.

## Impact
- Server: `migrations/0092_play_device.sql`; `api/playback.rs` (`record_progress` takes the caller's session; every caller: REST, Jellyfin, Subsonic, casting, DLNA); `api/stats.rs`. Tests in `tests/it/stats.rs`.
- Web: `pages/server/[key]/people/[id].tsx`, `pages/server/[key]/index.tsx`, `pages/server/[key]/users.tsx`.
- Apps: server pages are in the desktop apps and the browser only; the Apple TV has none.
- e2e: `apps/web/tests/e2e/history.mjs`.
- Website: the catalog's Server section and the server feature page.
