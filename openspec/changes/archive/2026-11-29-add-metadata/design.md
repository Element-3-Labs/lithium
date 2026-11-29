# Design: add-metadata

## Context

Items are created by the scanner with parsed titles and a `match_key`. This change adds a background worker, patterned on the scanner (one runner, coalesced requests), that fills metadata columns and downloads images.

## Goals / Non-Goals

**Goals:** testable without the network (provider base URLs injectable, tests use a local mock server); one provider module per service, each a few functions returning a common `Matched` struct; never block scans on metadata.

**Non-Goals:** a plugin interface for providers (comes with the addon protocol in M6); refreshing matched items periodically.

## Decisions

### D1. Schema (`0004_metadata.sql`)
Columns added to `items`: `overview`, `genres` (JSON array), `external_ids` (JSON object), `air_date`, `poster` / `backdrop` (file names under `<data>/images/<item id>/`), `metadata_status` (default `pending`), `metadata_updated_at`, `provider_id` (id at the provider that matched it). Existing tracks and videos are set to `none`; new ones get `none` at insert (the scanner sets it by kind). A `settings (key PRIMARY KEY, value)` table stores `tmdb_api_key` and `metadata_language`.
`title`/`sort_title` are overwritten with the canonical title; `match_key` is not, so rescans still find the item.

### D2. Worker (`metadata::Agent`)
`Agent { db, events, http, providers: ProviderUrls, images_dir, running: Mutex<(bool, bool)> }`. `request()` starts a run, or flags one rerun. A run selects work in order: movies, shows, artists, then albums, then seasons/episodes. Batches of 50, until none are left:
`metadata_status = 'pending' OR (metadata_status = 'failed' AND metadata_updated_at < now - 1h)`. Movies are excluded while no TMDB key is set. The scanner calls `agent.request()` after each scan with changes; `run_until` calls it on start; setting a TMDB key calls it.
Each item is processed alone, and errors are recorded per item, so one bad item never stops the run. A `metadata.updated` event with the library id is published after each batch (the UI refreshes).

### D3. Providers
- **TMDB:** `GET /search/movie?query&year&language` (retry without year if empty), pick first result whose `release_date` year equals the parsed year, else first; `GET /movie/{id}?append_to_response=external_ids&language`. Images `https://image.tmdb.org/t/p/original{path}`. Auth: `api_key` query parameter (works for v3 keys; v4 read tokens use `Authorization: Bearer`. Keys longer than 40 characters are sent as bearer).
- **TVmaze:** `GET /singlesearch/shows?q=` → show; `GET /shows/{id}/episodes?specials=1` → episodes; `GET /shows/{id}/seasons` → season posters. Summaries are HTML; tags are stripped. Episodes match on (season, number); specials (`number = null`) map to season 0 by order. TVmaze has no TMDB id; external ids `tvmaze`, `thetvdb`, `imdb` are stored.
- **MusicBrainz:** `GET /ws/2/artist?query=artist:"…"&limit=5&fmt=json` (take score 100 or the first), `GET /ws/2/release-group?query=releasegroup:"…" AND arid:<artist mbid>&fmt=json`. Cover `https://coverartarchive.org/release-group/{mbid}/front-500` (a 404 means no cover). Album matching needs the parent artist matched first (ordering in D2). Lucene special characters in queries are escaped.
Each provider has a tiny rate limiter: a `Mutex<Instant>` holding the next allowed time, awaited before each call.

### D4. HTTP and privacy
One `reqwest::Client` with User-Agent `Lithium/<version> ( <project URL> )` (MusicBrainz throttles clients without a contact URL; the project URL is a placeholder until Lithium has a public home page), 15 s timeout, rustls. No user data is ever part of a request; queries contain only titles, years and provider ids.

### D5. Images
Downloaded to `<data>/images/<item_id>/poster.<ext>` (extension from content type). Served with `Cache-Control: public, max-age=604800`; the URL carries `?v=<metadata_updated_at>` so a refreshed image changes URL. Resizing: decode with `image`, `resize` (Lanczos3) to the bucket width keeping the aspect ratio, encode JPEG quality 85, save as `poster_w320.jpg`. Resizing runs in `spawn_blocking`. Never upscale.

### D6. API
| Method | Path | Access |
|---|---|---|
| GET/PUT | `/settings/metadata` | admin |
| GET | `/items/{id}/images/{kind}` | visible item |
| POST | `/items/{id}/metadata/refresh` | admin, `202` |
| PUT | `/items/{id}/metadata/match` | admin, `200` with item |

## Risks / Trade-offs

- [TMDB key stored in plain text in SQLite] → The database file is only readable by the server user, and the key is never returned by the API. Encryption at rest with a key stored next to the DB adds little; revisit with a secrets store. Marked `shortcut:` in code.
- [TVmaze matching by title can pick a same-named show] → Manual match fixes it; the parsed year from folders like `Doctor Who (2005)` is used to prefer the show whose premiere year matches.
- [MusicBrainz at 1 req/s makes large first imports slow (~2 requests per album)] → Runs in the background; artwork appears progressively, with events telling the UI to refresh.
- [Provider API changes] → Each provider is isolated; tests pin the response shapes we rely on.
