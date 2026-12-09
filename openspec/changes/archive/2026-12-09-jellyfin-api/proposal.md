## Why

Lithium speaks Subsonic to third-party music apps, but some of the best music apps speak only Jellyfin: Finamp, Manet, Music Assistant (and Feishin, which speaks both). People who use them can't play their Lithium music there. A music-only subset of the Jellyfin API lets them sign in, browse, stream, keep favorites and playlists, and count their plays, with the same rights as everywhere else.

## What Changes

- A Jellyfin API for music at `/jellyfin/*`, and at the root paths Jellyfin apps use (`/System`, `/Users`, `/Items`, `/Audio`…, capitalized as Jellyfin writes them, so no Lithium page clashes).
- Apps sign in (`/Users/AuthenticateByName`) with the person's username and **music app password**: the one Subsonic apps already use, one per person. Each sign-in gets a random access token, stored hashed; a new or turned-off password revokes every token. Sign-ins are throttled; local accounts only.
- Music only: music libraries are the views; artists, albums, tracks and playlists browse, sort, page and search; covers, streaming (the original file with ranges, or converted by FFmpeg when the app can't play it), downloads (with the person's download right), lyrics, instant mixes (from the radios), favorites, playlists, and plays (finished plays count and scrobble).
- Calls Lithium doesn't answer that apps expect a list from (`/Shows/NextUp`, `/Items/Resume`, similar items, theme media, search hints, sessions) get an empty list; capability reports get 204; other unknown calls get 404 (logged at debug). Request logs leave out the query of Jellyfin calls (`api_key` can be there).
- Settings → Music apps says "music app password", shows the address for Subsonic apps and for Jellyfin apps (the same: the server's root, where Jellyfin apps look), each with the apps it works with.

Deviations, by choice of the smallest sound option:
- Music libraries aren't age-limited in Lithium (parental controls cover video), so the Jellyfin API follows library access, as Subsonic does.
- Instant mixes are the radio's mix seeded with the item (its artists, similar artists and genres), drawn in batches up to the limit asked (at most 100).
- `TranscodingProtocol=hls` is answered with a progressive stream (the converted file), not an HLS playlist.
- Genres have ids (a hash of the name) so apps can open them; `GenreIds` and `Genres` filter.
- No live sessions or remote control (`/Sessions` lists nothing); `Fields` is ignored: items always carry what music apps read. Not answered: ratings (likes), marking unplayed, moving a playlist entry, items by name (`/Artists/{name}`).
- Covers: Jellyfin serves images without a token, and apps load them in image elements. Lithium keeps covers private: a cover loads with the token, or with the item's image tag (an HMAC of its id, given only in the item's JSON).
- Lithium has no disc numbers: every track is on disc 1.

## Capabilities

### New Capabilities
- `jellyfin-api`: the music subset of the Jellyfin API for third-party music apps.

### Modified Capabilities

## Impact

- Server: `src/music_api/` (shared by Subsonic and Jellyfin: visibility, song/album/artist queries, conversion), `src/jellyfin/`, migration `0084_jellyfin_tokens.sql`, routes in `api/mod.rs`, log filter in `lib.rs`, CORS headers, token revocation in `api/subsonic.rs`.
- Web: `pages/settings/music-apps.tsx` (wording, both addresses).
- Tests: `tests/it/jellyfin.rs`, e2e `music-apps.mjs`.
