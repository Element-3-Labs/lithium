## Why

People who keep their listening history on ListenBrainz or Last.fm lose it when they play from Lithium, and their years of plays don't come with them. Lithium should send what each person plays to their own account, and bring their past plays and loved tracks in once.

## What Changes

- Each person can link ListenBrainz (a user token) and Last.fm (approved on last.fm) in Settings → Music apps.
- Tracks played to the end (from the app, casting, Subsonic apps or offline downloads) are sent once, "now playing" as they start, through a queue that retries when the service is down. Imports (Plex, device sync) are never sent.
- Favorites become loved tracks on Last.fm, and stop being loved when removed.
- "Import past plays" brings a person's listens (and Last.fm loved tracks) into play counts, history and Favorites, once; running it again adds nothing twice.
- Last.fm needs an API key: builds carry Lithium's own; an admin can use theirs (server settings → Metadata, Advanced).

## Capabilities

### New Capabilities
- `scrobbling`: linking listening-history services, sending plays and loves, importing past plays.

### Modified Capabilities

## Impact

- Server: migration (`user_scrobblers`, `scrobble_queue`, `scrobble_imports`), `src/scrobble/`, hooks in `api/playback.rs`, `api/playlists.rs`, `subsonic/user.rs`; `/me/scrobblers` API; Last.fm keys in metadata settings; provider URLs gain Last.fm.
- Web: `pages/settings/music-apps.tsx` (Listening history), `pages/server/[key]/settings/metadata.tsx` (Last.fm key).
- Tests: `tests/it/scrobble.rs`, e2e `scrobbling.mjs`.
