## Context

Title pages already open by provider id (`/title/tmdb-603`, `/title/thetvdb-81189`, `/title/mb-<mbid>`) and merge the copies found on every server through `GET /items/lookup`. Requests (`POST /requests`) take a TMDB, TVmaze or MusicBrainz id.

## Decisions

- **Public data, fetched by the app.** Discover doesn't depend on any server: the web client (and so the desktop and TV shells) calls the providers directly. Every one of them answers CORS with `Access-Control-Allow-Origin: *` (checked with an `Origin` header: TMDB including the preflight for `Authorization`, TVmaze including the 301 of `/lookup/shows`, ListenBrainz, MusicBrainz, and the Cover Art Archive's redirect).
- **TMDB key.** Lithium's own key is built in (`VITE_TMDB_KEY`, kept in `apps/web/.env.local`, never committed). v3 keys are sent as `api_key`, v4 tokens as a bearer.
- **References.** Every tile carries the reference its title page uses: `tmdb-<id>` for movies, `thetvdb-<id>` for TMDB shows (local shows are matched through TVmaze and carry TheTVDB ids; shows without one are left out), `tvmaze-<id>` for TVmaze shows, `mb-<mbid>` for albums and artists.
- **Servers.** "Is it here?" is `GET /items/lookup` on each signed-in server, six at a time. The person's request states come from `GET /requests` on the first server that lets them ask (`canRequest`), and requests go there too.
- **Cache.** Provider answers are kept in memory for 6 hours, by URL; failures aren't kept. A failing row is dropped, not the page.
- **Genre.** With a genre chosen, rows come from `/discover/{movie|tv}` with `with_genres`: Popular, Best rated, New, and Coming soon (movies).
- **Kids.** The strictest `max_age` among the person's servers applies. Rows use `/discover/...` with `certification_country=US&certification.lte=<US certification for the age>`, then every title's certification is checked in the person's region (one cached call per title), so unrated titles and titles above the age are hidden whatever TMDB's filter lets through. TVmaze has no ratings, so kids get no show rows without a key. The not-here view applies the same rule.
- **For you.** Seeds are the person's titles on their servers, most recently played first: `GET /me/continue`, the shows of `GET /home`'s "next", and its "rediscover" titles. Movies need a TMDB id; shows a TheTVDB or IMDb id, found on TMDB with `/find`.
- **Not here.** Details are fetched client-side: TMDB for movies; TVmaze for shows (TheTVDB and IMDb ids go through `https://api.tvmaze.com/lookup/shows`, and the TVmaze id is what's requested), with TMDB's backdrop, score, cast and ratings when there's a key; MusicBrainz for albums, else artists with their albums and EPs.
- **MusicBrainz** asks for one request per second and a User-Agent a browser can't set, so it is only called to open an album or artist page, paced at 1.1 s, and a 503 is tried again twice. Music rows come from ListenBrainz alone, with covers from the Cover Art Archive.

## Risks / Trade-offs

- A server checks a requested title with its own providers: a server without a TMDB key refuses movie requests ("Movies need a TMDB key"), and the dialog shows that answer.
- Request states in rows are only known where the tile's id is the request's (movies, albums, TVmaze shows); TMDB show tiles show no "Requested" badge. The not-here view knows it.
- Music has no "For you" row: servers don't say which artist a person plays most.
- First loads of TMDB show rows make one `external_ids` call per show, and kids rows one certification call per title (cached after).
