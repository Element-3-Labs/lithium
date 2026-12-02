## Sources
- **ListenBrainz `/1/explore/fresh-releases/`**: release groups with their release date, artist MBIDs and a Cover Art Archive release. `days` is a window around *today* (at most 90), with `past` / `future`; a week is covered by asking enough days on the side(s) it falls on, then keeping that week. Albums and EPs only (singles are too many). No key.
- **MusicBrainz release group `first-release-date`** for a wanted album, already read when an album is added (`Matched.air_date`).

## Decisions
- **User calendar, client-side** (like Discover and the rest of that calendar): one cached request per window.
- **"From your libraries" by artist**: a new album is never in a library yet, so it's "mine" when one of its artists is. The person's music libraries' artists (MusicBrainz ids in `external_ids.musicbrainz`) are read once per servers set (`/libraries/{id}/items`, paged at 500) and cached for the session. `shortcut:` a very large music library reads several pages once.
- **Album date on the wanted row** (`release_date`, migration 0045): set when the album is added, refreshed by the daily stale refresh while it's empty or not past, so no MusicBrainz request happens per calendar view.
- **Server-side discover**: ListenBrainz through the metadata HTTP client with MusicBrainz's rate limiter, cached an hour like the other providers; `ProviderUrls.listenbrainz_api` so tests mock it.
- **No age filter on music** (as elsewhere); Kids profiles keep "only what's here", which for music means their libraries' artists.
