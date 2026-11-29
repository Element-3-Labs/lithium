## Context

Library items are created by the scanner from files and pruned when their files disappear. So a wanted movie that has no file yet cannot be an `items` row.

Indexer search, release parsing, decisions and the torrent engine all exist already (`acquire::*`).

## Decisions

### Separate `wanted` tables, status derived from the library

`wanted(id, library_id, kind, provider, provider_id, title, year, external_ids, poster_url, quality_profile_id, monitor, added_at, refreshed_at)`.
- `provider` is `tmdb` for movies and `tvmaze` for shows, the providers the metadata agent already uses.
- `(kind, provider, provider_id)` is unique.

`wanted_episodes(wanted_id, season, episode, title, air_date, monitored)`.

"Have" is computed, not stored, so it is never stale:
- a movie item whose `external_ids` has the same tmdb id and has a media file; or
- for a show, the show item with the same tvmaze id, then its season and episode children by `index_number`.

The quality of the existing file is `quality::of(release::parse(file name))`. That is enough for upgrade decisions, because files from downloads keep release-style names. Status is one of:
- `missing`;
- `downloading`: an active download is linked to that target;
- `available`: quality at or above the cutoff;
- `upgradable`: allowed by the profile, below the cutoff.

Rejected alternative: placeholder rows in `items`. That would touch the scanner, browsing, permissions and the metadata agent.

### Targets and searching

A **target** is either a movie or a show episode: `(wanted, season, episode)`.

An episode is searchable when all of these hold:
- it is monitored;
- it has aired (`air_date` ≤ today);
- it is missing or upgradable;
- it has no active download.

A search builds a `SearchQuery`:
- movies: `imdb`/`tmdb`;
- episodes: `tvdb` + season/episode, with the indexer's text fallback `"Title S01E02"`.

The search then:
1. keeps releases whose parsed title matches the wanted title. Matching is normalized: lowercase alphanumerics, "&" read as "and", and a trailing year in the title dropped. Movies must also match the year ±1, and episodes the season and episode;
2. evaluates each release with the profile and the existing quality;
3. drops releases whose info hash is already in `downloads`, so a failed release is not retried forever;
4. skips Usenet;
5. grabs the highest score through `Engine::add`, recording `wanted_id`, `season` and `episodes`.

### RSS

Every 15 minutes, each enabled indexer's recent feed is fetched (`t=search` with no query) and each release is matched against every wanted entry by title:
- a movie needs a year match;
- an episode release needs its season and episode;
- a season pack (season, no episodes) is accepted only when every aired, monitored episode of that season is missing.

Matches are then grouped per target and judged as above. During the same loop, a show's episode list is refreshed from TVmaze when it is more than 24 h old. Newly announced episodes are monitored when `monitor` is `all` or `future`.

`future` means that episodes known when the show is added are unmonitored, and later ones are monitored.

### Concurrency

One monitor task owns automatic searches (on add, on demand, RSS); requests go through an mpsc channel, so two searches for the same target never race. The work is mostly network, and indexers rate-limit, so it runs sequentially.

### API

All of it is admin-only, tag `monitoring`:
- `GET /discover/search?kind&q`: candidates, each with `wanted_id` when already wanted;
- `GET /wanted?kind`;
- `POST /wanted`;
- `GET /wanted/{id}`, which includes episodes and statuses;
- `PATCH /wanted/{id}`;
- `DELETE /wanted/{id}`, which never touches files or downloads;
- `POST /wanted/{id}/search` and `POST /wanted/search` (queued; respond `202`);
- `GET /wanted/{id}/releases?season&episode` (manual);
- `POST /downloads` accepts `wanted_id`, `season` and `episodes`.

Event: `wanted.changed {id}`.

## Risks

- **Title matching is heuristic.** A wrong match is limited by the year and episode checks and by profile rules; manual search shows everything.
- **Missing TMDB key.** Without a TMDB key, movies cannot be added. The API answers `400` with a pointer to Settings → Posters and info.
