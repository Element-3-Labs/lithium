## Why

Music apps built for the Subsonic API (Symfonium, Feishin, Tempo, Substreamer, DSub, Amperfy, play:Sub…) can't play music from a Lithium server: there are no `/rest` routes. Lithium already has what they need (browsing, access rules, streaming with ranges, artwork, lyrics, play history, favourites, playlists); this change adds a Subsonic layer over it, so people can use the music app they already like.

## What Changes

- A Subsonic API (version 1.16.1, OpenSubsonic) at `/rest/{method}` (`.view` optional), GET and POST form, XML by default and JSON with `f=json`, errors with Subsonic's codes.
- Sign-in with an **app password** per person, made and turned off in Settings, stored encrypted; clients use the md5 token form (`t` + `s`) or the plain form (`p`, `p=enc:`). Failed sign-ins are throttled. The person's real password never goes to third-party apps; remote (friend) accounts can't make one.
- Everyday music only: browse (folders, artists, albums, songs, directories, genres), album lists, random songs, search (an empty query lists everything, paged), stream (the original file with ranges, or converted to MP3 or Opus with FFmpeg), download, covers, lyrics, stars (the person's Favorites), ratings, play reporting, playlists and the saved play queue. Everything goes through the person's access rules.
- `GET`, `POST` and `DELETE /api/v1/me/subsonic`: the app password's state, a new one (shown once), turning it off.
- Web: a "Music apps" settings page (server address, username, Make a password, last used, Turn off) and a command palette entry.
- Docs: a "Music apps" page on the site, and a line in the PRD.

## Capabilities

### New Capabilities
- `subsonic-api`: the Subsonic-compatible API for third-party music apps, and its app passwords.

### Modified Capabilities

## Impact

- Server: new `src/subsonic/` (mod, auth, browse, media, user, xml), `src/api/subsonic.rs`, migration `0075_subsonic.sql` (`subsonic_passwords`, `subsonic_queues`), the `/rest` mount in `api::router`, the `md-5` crate.
- Web: `pages/settings/music-apps.tsx`, `SettingsLayout.tsx`, `lib/commandPalette.ts`.
- Not in this change: podcasts, radio, shares, jukebox, chat, video, bookmarks, user admin; remote access over iroh (these apps need a plain HTTP address); disc numbers, ReplayGain and multiple artists (the library doesn't store them yet).
