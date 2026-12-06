## Why

Score chips name their source in words ("Rotten Tomatoes 88%"), which is long next to several scores, and the "Rating" sort always uses each title's best score, whatever its source. People who trust one source want to sort by it, and most prefer to recognise sources at a glance.

## What Changes

- Score chips show a small icon per source (IMDb, Rotten Tomatoes fresh or rotten, Metacritic by score colour, TMDB, TVmaze), drawn for Lithium (not the providers' logos). On by default; a device setting brings back the names.
- A device setting picks the source behind a library's "Rating" sort: best score (default), TMDB, IMDb, Rotten Tomatoes or Metacritic. The sort's label shows the chosen source.
- `GET /libraries/{id}/items` and `/items/index` accept `rating_source` with `sort=rating`.

## Capabilities

### Modified Capabilities
- `library-browsing`: the rating sort can use one source.
- `web-ui`: rating icons and the rating sort's source in Appearance settings.

## Impact

- Server: `api/items.rs` (sort SQL), OpenAPI and `packages/api-client`.
- Web: `ScoreChips`, a new `ScoreIcon`, `lib/ratingPrefs.ts`, Appearance settings, the library page and `lib/librarySort.ts`.
