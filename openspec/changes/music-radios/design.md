# Design

## Context
Radio libraries hold live stations (`items` kind `station` + `stations`). Smart playlists filter music with `SmartRules`/`smart_sql`. The client queue (`packages/core/src/queue.ts`) pauses at its end.

## Decisions

- **A radio is an item** (`kind = 'mix'`, rules in `mixes`), so the library grid, search, access rules (`item_visible`) and posters work unchanged. `Item.mix_rules` carries the rules for the edit form.
- **A radio is a queue source.** The client plays ordinary tracks (scrobbles, play counts, lyrics, Now Playing all work) and asks `POST /radio/next` for 10 more when 3 or fewer are left. The queue carries `radio: { source, title }`; `afterEnd` never pauses it.
- **Picking in two steps.** SQLite here is built without math functions (`ln`, `pow`), so an exact weighted draw (Efraimidis–Spirakis) can't be written in SQL. Step 1 orders the candidates by `uniform random / weight` (heavier tracks come first more often) and keeps 200 ids with their artist; only `id` and the artist are read, never the whole library's item columns. Step 2, in Rust, takes 10 in that order keeping artists 3 tracks apart (the excluded tail counts), relaxing the spacing then the exclusion when the pool runs dry, and reads those 10 as `Playable` rows. Returning `Playable` (an `Item` plus album and artist) rather than plain `Item`, as the plan said, gives the queue the album and artist names and links it shows for every song.
- **Weights.** F (familiar) = min(plays,10)/10 + favourite + own rating/10; N (new) = never played + 1/(1 + artist plays/5); weight = 1 + 4·(1−d)·F + 4·d·N, d = discovery/100; seed and similar artists ×2.
- **`not_lately`** means played before but not in the last 90 days (never played is `never`): what "Rediscover" needs.
- **Similar artists on the server.** `metadata::listenbrainz::similar_artists` calls LB Radio, cached per artist MBID in `similar_artists` for 30 days; a failure is remembered for an hour (so an offline server doesn't wait on every refill) and the seed then uses its artists, genres and years only. Discover's "Because you listen to …" row keeps its own client call.
- **Suggested radios are computed** per request; keys are `genre:<name>`, `decade:<year>`, `rediscover`, `new`, `favorites`, and `{ suggested: key }` turns a key back into rules without listing them again. `GET /radio/suggested` takes no `library` parameter (the plan had `?library=`): the suggestions depend on the listener, not on the Radio library showing them.
- **`GET /radio/genres`** (not in the plan): the genres the Make a radio form offers. A library's genres endpoint lists only its top items' own genres (artists'), which miss genres tagged on albums and tracks; this one reads each visible track's genre as radios match it.
- **Preview** uses `{ rules }` as a source of `/radio/next`, so the dialog previews unsaved rules with the same picker.
- **Mosaic poster**: on save, the first 4 albums (with covers) the radio plays for the admin saving it, each cropped square, in a 512 px 2×2 JPEG stored as `local_poster`, like a station's logo; 1–3 covers repeat; none leaves the radio's icon.
- **Admin only** for mix CRUD (`Admin` extractor), listed in `ADMIN_ONLY`; `POST /radio/next` is a read (`READ_POSTS`).

## Risks
- Weighted random isn't exact (`u / w` instead of `u^(1/w)`): heavier still wins more, which is what the dial needs.
- Suggested radios run a few queries per request; fine for one person's library, cached nowhere.
