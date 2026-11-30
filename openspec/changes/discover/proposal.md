## Why

People can search their libraries and request a title they already know. They have no way to find titles they don't know yet.

## What Changes

- **Discover page** (sidebar, after Search, for everyone): rows of movies, shows and music. The app fetches them itself from public sources (TMDB, TVmaze, ListenBrainz, MusicBrainz, the Cover Art Archive); servers are only asked whether they have a title, and receive requests.
  - Movies (TMDB): Trending this week, Popular, Best rated, In cinemas now, Coming soon.
  - Shows (TMDB): Trending this week, Popular, Best rated, Airing this week, New shows. Without a TMDB key: TVmaze's "Airing now" and "Season premieres".
  - Music (ListenBrainz, no key): Trending albums, Top artists, Fresh releases.
  - **For you:** TMDB recommendations for the movies and shows the person watched lately on their servers.
  - **Genre pills** for movies and shows: every row is limited to the genre.
- **Kids profiles:** movie and show rows only list titles certified for the profile's age; unrated titles are hidden. Music is unchanged.
- **TMDB key:** built into the app at build time (`VITE_TMDB_KEY`). Without it, movies show a short note and shows come from TVmaze.
- **Titles that aren't here:** opening one shows its details (poster, backdrop, overview, scores, cast; an artist's albums) with a **Request** button using the Requests feature.

## Capabilities

### New Capabilities
- `discover`: client-side rows from public data, genres, kids filtering, caching, and the not-here view with Request.

### Modified Capabilities

## Impact

- Web only: `lib/discover/` (`tmdb.ts`, `tvmaze.ts`, `listenbrainz.ts`, `musicbrainz.ts`, `rows.ts`, `detail.ts`, `servers.ts`, `cache.ts`), `pages/discover.tsx`, `components/DiscoverTile.tsx`, `components/NotHere.tsx`, `components/RequestDialog.tsx` (lifted from the Requests page), `components/Row.tsx` (lifted from Home), the title page's not-found branch, the sidebar, `src/env.d.ts`.
- No server change: servers answer `GET /items/lookup`, `GET /me/continue`, `GET /home`, `GET /requests` and `POST /requests` as before.
