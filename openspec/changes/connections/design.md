# Design

## Context
Lithium matches items by provider ids (`items.external_ids`, the helpers in `api/search.rs`). It adds wanted titles with `api/wanted.rs::create_entry` (409 if present). It writes watch state in `api/playback.rs`; `record_offline` takes a time. Secrets are sealed with `share/secrets.rs`. Shows are keyed by TVmaze, and TVDB ids map through `acquire/catalog.rs::canonical`.

## Goals / Non-Goals
**Goals:** take over Plex's per-person state and the *arr apps' monitored titles; keep up hourly; never lose newer Lithium state; never write to them.

**Non-Goals:** two-way sync, other apps.

## Decisions
- **Tables (migration 0048):**
  - `app_connections`: kind, name, url, sealed secret, options JSON, last result and error.
  - `app_connection_users`: Plex user → Lithium user.
  - `app_sync_marks`: per connection and external key, the external time last applied, so re-runs only apply changes.
  - `user_ratings`, if missing.
- **Module `connections/`:**
  - a scheduler: hourly, Sync now, one run at a time;
  - `plex.rs`: PIN sign-in through plex.tv, Home users and their switch tokens, `/library/sections/*/all?includeGuids=1`, history, playlists, collections;
  - `arr.rs`: Radarr v3, Sonarr v3, Lidarr v1;
  - the API in `api/connections.rs`, for admins.
- **Matching** is a pure function over Plex guids (`tmdb://`, `imdb://`, `tvdb://`, MusicBrainz) and titles: provider ids first, episodes by show then number, then title and year.
- **Writes:** the play-state upsert takes a user id (refactored out of `playback.rs`), newer-wins by `last_played_at`. History rows are inserted once (keyed by Plex history id in the marks).
- **Playlists:** manual playlists owned by the person, created once (keyed in the marks), items appended.
- **The *arr apps:** `create_entry` per monitored title (TVDB → TVmaze for shows), then season monitoring via the wanted episodes update. Profiles are mapped by name. Search only when asked.

## Risks / Trade-offs
- **Unmatched titles:** Plex items known only by `plex://` guids match by title, which can be wrong. The fallback requires the year to match, and is listed.
- **Plex API changes:** Plex's private API can change; failures show on the card and nothing else breaks.
- **Big libraries:** read in pages, with marks so later runs are quick.
