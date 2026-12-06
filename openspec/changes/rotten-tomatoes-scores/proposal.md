## Why

Lithium reads Rotten Tomatoes scores through OMDb (the owner's key), yet libraries end up with almost none: a details refresh while OMDb is paused (after its 1,000-a-day free limit) erases the IMDb, Rotten Tomatoes and Metacritic scores already stored, and a title missed during the pause is never asked again. The score also shows only as a chip on a title's page, and never on titles a server doesn't have.

## What Changes

- OMDb becomes its own background pass: titles without OMDb scores are asked first, then each again after 90 days, within OMDb's daily limit; a pause stops it until the limit resets.
- A details refresh keeps the stored OMDb scores; OMDb is no longer asked during the details fetch.
- Metadata settings show how many titles have their scores, and when a paused OMDb resumes.
- Libraries: sort by Rotten Tomatoes, and a "Fresh only" filter (60% and up).
- Poster tiles show the Rotten Tomatoes score in their caption ("2012 · RT 88%").
- `GET /api/v1/scores?imdb=…` returns OMDb scores for any IMDb id, cached 30 days, so a title's page shows Rotten Tomatoes for titles no server has (Discover, search, requests). Tiles don't ask, to keep within the daily limit.

## Capabilities

### Modified Capabilities
- `metadata`: the OMDb pass, scores kept across refreshes, progress.
- `library-browsing`: the `rotten_tomatoes` sort and the `fresh` filter.
- `discover`: Rotten Tomatoes for titles that aren't here.

## Impact

- Server: `metadata/mod.rs` (OMDb pass, `store_details`), a migration (`items.omdb_checked_at`, `provider_scores`), `api/items.rs`, `api/settings.rs`, a new `/scores` route, OpenAPI.
- Web: `PosterTile`, the library page, `NotHere`, TMDB movie mapping (`imdb_id`), metadata settings; `packages/core` (`rtCaption`).
