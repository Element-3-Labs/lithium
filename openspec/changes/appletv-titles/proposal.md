## Why

Phase 3 of making the Apple TV app match the web UI's TV mode 1-for-1. After `appletv-browse`, a title page on the TV was still phase 1's sketch: no scores, Favorite, Later, Play on… or "⋯" menu, no tracks, no cast, no item menu on tiles, and its address (`item/[id]`) wasn't the web's. Home also put first focus on a later row (the Clips shelf) when its rows loaded out of order, and a title's cover could stay blank after a slow or failed load.

## What Changes

- The pure logic both apps need moves into `@lithium/core`, with its tests: the title page's helpers (`titleFacts`, `coverShape`, `pickEpisode`, `nextUpLabel`, `watchedLabel`, `CHILDREN_HEADING`, `isMusic`, `isQueueable`, `isPlayable`), track formats (`audioFormat`, `audioDetails`), stream lines (`streamLine`, `qualityName`), playlist kinds (`mediaKind`, `accepts`, `can`, `builtinKinds`), and the providers' title details (TMDB, TVmaze, MusicBrainz, iTunes: `titleDetail`, `upcoming`…), which each app configures with its TMDB key and the person's language. The web imports them from core, with no behaviour change.
- Apple TV title page at the web's address, `title/[ref]` (`s-<server>-<id>`, or a provider reference merged by number for seasons and episodes): the cover in the web's shapes, title, watched pill, facts, score chips, stream line, next airing, tagline, overview; actions in the web's order and words: Play / Resume / "Play S1 · E2", Play on…, From the start, Mark watched, Favorite, Later and "⋯" (Play next, Add to queue, Go to artist, Add to playlist…); no admin entries.
- Children: a show's seasons and an artist's albums as the web's album grid, a season's episodes as SeasonList rows (thumbnail, title link, watched check, Play), an album's tracks as the TrackList (format, length, its own menu). Then Cast & crew (crew links and actor portraits, each to the person's page) and, with Advanced on, the Details panel.
- Every tile opens its title page and, held, its item menu (`onLongPress`): Play/Resume, Play from the beginning, Mark watched, Go to season/show, Favorites, Later, Add to playlist… (and queue actions for music and videos). "Add to playlist…" opens the web's picker (or a new playlist).
- A provider's title no library has shows NotHere: its details from the providers, Request to add (with the request dialog), the request's state, Stream now into a streaming library, tracks, albums, seasons and cast.
- Home's first focus follows the web's rule: the first tile of the first row, moving up when an earlier row loads, until the person moves.
- Covers load reliably: a failed image load is tried again; a provider's image goes without the session token.
- e2e: `appletv.mjs` walks the title page (actions by label, Mark watched and back, Favorite, seasons to episodes, Cast & crew to a person, the long-press menu, Details); `appletv-parity.mjs` adds movie, show, season and album title pages.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app's title pages and item menus match the web UI's TV mode.

## Impact

- `@lithium/core` gains `titlePage`, `tracks`, `stream`, `playlists` and `discover/*`; the web's modules of the same names re-export them (`lib/discover/configure.ts` gives the providers the web's TMDB key and language).
- `apps/appletv`: new route `title/[ref]` (replacing `item/[id]`); new components TitleHeader, ScoreChips, TileBadge, ItemMenu (host, button, actions), AddToPlaylist, PlayOn, CastRow, NextAiring, NotHere, title/SeasonList, title/TrackList; the session knows the server's key; Favorites and Later are loaded once (`lib/builtins.ts`).
- The tvOS build reads `EXPO_PUBLIC_TMDB_KEY` for movie details of titles not here (CI passes the TMDB secret).
- No server change.
