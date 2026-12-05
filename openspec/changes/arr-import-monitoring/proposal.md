## Why

Each Radarr, Sonarr and Lidarr connection copies every monitored title into Wanted every hour, all into one library. Admins want the opposite: bring their *arr list over once, decide per title where it goes, and from then on let Lithium monitor titles itself, like Sonarr's "Monitored" option.

## What Changes

- A **Monitored** switch on movies, shows, albums and artists of a library, for owners and admins. A monitored movie, show or album is its wanted entry with monitoring on (missing parts, new episodes and better quality are searched); a monitored artist is followed, and their new albums are added to Wanted once a day.
- New `GET`/`PUT /api/v1/items/{id}/monitoring`, `GET /api/v1/monitored-artists`, `DELETE /api/v1/monitored-artists/{id}`.
- **BREAKING** *arr connections no longer sync on their own nor with "Sync now"; their `library_id` and `search` options are dropped. Plex still syncs.
- New one-time **Import** for *arr connections: `GET /api/v1/integrations/{id}/import` lists the app's monitored titles and what will happen to each (monitor an existing title, already monitored, add to Wanted, or has files in the app but isn't in a library); `POST` imports the chosen rows, each wanted one into the library chosen for it.
- Web: the switch on title pages, an Import dialog on *arr cards, and a "Monitored artists" list on the Wanted page.

## Capabilities

### New Capabilities

### Modified Capabilities
- `monitoring`: the Monitored switch and followed artists.
- `app-connections`: *arr connections import once instead of syncing.

## Impact

Migration `0064_monitored_artists.sql`; `acquire/artists.rs`, `acquire/monitor.rs`, `api/monitoring.rs`, `api/wanted.rs`, `connections/{mod,arr}.rs`, `api/connections.rs`; `tests/it/{monitoring,connections}.rs`; the web title page, Connections page, Wanted page, a new `ArrImport` dialog; the generated API client.
