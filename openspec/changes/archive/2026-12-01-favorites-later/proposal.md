## Why
Two collections everybody keeps — what they love and what they mean to watch — shouldn't need making by hand, and "later" should tidy itself.

## What Changes
- Every person has a **Favorites** and a **Later** playlist on each server, made the first time they're needed. They take any media, are never shared, renamed or deleted, and come first in the sidebar.
- **♥ Favorite** and **Later** toggle buttons on movie, episode and clip pages; "Add to Favorites" / "Save for later" (and their Remove) in track, movie, episode and clip menus.
- **Later empties itself**: a title watched (or a track played to the end), or marked watched, leaves the person's Later — unless they turn on "Keep finished titles in Later" (Advanced settings).
- **New API**: `GET /playlists/builtin/{favorites|later}`; `keep_finished_in_later` on the account.

## Capabilities

### Modified Capabilities
- `playlists`: built-in Favorites and Later.
- `user-profiles`: the Keep finished titles in Later preference.

## Impact
Migration `0040_favorites_later.sql`; `api/playlists.rs`, `api/playback.rs`, `api/me.rs`, `auth.rs`; web `lib/playlists.ts`, `ItemMenu`, title page, settings.
