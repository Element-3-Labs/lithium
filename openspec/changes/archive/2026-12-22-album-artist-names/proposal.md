## Why
An album tile shows only its year ("2001"), so a row of albums from several artists (Home's Recently added, search, a playlist) doesn't say whose they are.

## What Changes
- Every listed album (and song) carries `artist_name`, not only search results.
- An album tile's caption reads "Artist · Year" on the web and the Apple TV. An artist's own page keeps the year alone, the artist being the page's.

## Capabilities
### Modified Capabilities
- `library-browsing`: item responses name an album's or a song's artist.

## Impact
- Server: `item_columns()` in `api/items.rs`; search no longer adds `artist_name` itself.
- Web and Apple TV: `PosterTile`, the artist page, search.
- e2e: `apps/web/tests/e2e/home.mjs`.
