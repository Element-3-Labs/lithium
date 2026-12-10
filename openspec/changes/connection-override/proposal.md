# Proposal

## Why
Connections (Plex, Jellyfin, Navidrome, Sonarr, Radarr, Lidarr) only ever add to Lithium: re-importing brings what's new, and Lithium's own newer state wins. Someone who keeps using the other app for a while, or whose Lithium state drifted, has no way to make the other app the truth again. An admin needs an **Override**: erase what Lithium holds of what that app covers, then import it all again (FR-15 per-user state; FR-5 monitoring; PRD §1, Lithium takes over from these tools).

## What Changes
- Each connection's actions get **Override with {app}…** (admins only), styled as danger.
- A dialog shows what will be erased, per person mapped to the app (play states, plays, ratings, favorites, copied playlists), or the wanted titles an *arr app replaces; its button stays disabled until the connection's name is typed.
- **Plex:** for each mapped person, their watch state, history, ratings and the playlists and collections copied from Plex (as the connection's options choose) are erased, then Plex is synced again in full.
- **Jellyfin, Navidrome:** each mapped person's music play state, ratings, Favorites tracks and copied playlists are erased, then imported again. Listening history stays (they don't bring it back).
- **Sonarr, Radarr, Lidarr:** the wanted shows or movies, or the followed artists, are replaced by the app's whole list, in the suggested libraries. Files and downloads stay; nothing is searched.
- The database is copied to `<data>/before-override/` first (the 3 newest kept). The erase is one transaction and writes removal stamps, so a person's other servers don't give the state back. Nothing is sent to Last.fm or ListenBrainz.
- `GET /integrations/{id}/override` (the plan) and `POST /integrations/{id}/override` (`{ confirm }`).

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `connections`: an override per connection.

## Non-goals
- Erasing only what came from the app (Lithium doesn't record where each row came from).
- Overriding only some of the mapped people.
- Writing to the other app.
