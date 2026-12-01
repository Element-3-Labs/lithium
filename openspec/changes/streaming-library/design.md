# Design

## Context
See proposal.md for why. What the code gives us today (server paths relative to `crates/lithium-server/src`):

**Libraries**
- `libraries.kind` has a CHECK on its four values (0003).
- About five exhaustive kind maps in the web app (`LibraryCard` `icons`/`count`, `AppNav` `kindIcon`, `lib/home.ts` `STAT_WORDS`, `LibraryFields` `defaultNames`) and roughly 20 more `kind ===` checks.
- Items are inserted only by the scanner (`library/scan.rs:1402`), and **every scan deletes items without files or children** (`remove_orphans`, scan.rs:1437).

**Visibility**
- List queries (items, home, search, `present`) restrict items only through `item_visible` (`library/mod.rs:220`) plus `age_filter`. None of them needs media files.
- Progress and watched state are keyed by item id (`api/playback.rs`). Playback starts from a **media file id** (`api/stream.rs:88`), and `Transcoder::start` already takes a path and a separate tool input string (a loopback URL works; `api/downloads.rs:372` does this for downloads).

**Indexers**
- `api::indexers::search_all(state, &SearchQuery)` (indexers.rs:335) queries every enabled indexer in parallel and records `last_error`, with no rate limiting.
- `decide::evaluate` and `indexers::judge` score releases against a quality profile's rules.

**Monitor**
- A FIFO job queue (`Job { Entry, AllMissing, Rss, Import }`, monitor.rs:763) and a 15-minute RSS tick.
- `rss()` matches releases to `wanted` rows through `names()` (monitor.rs:280).

**Torrent engine (librqbit 9.1)**
- `Engine::add(NewDownload)`, `prepare_stream`, `open_stream` (streams pieces at the read position first), the loopback `StreamServer::url(hash, file)`, seeding rules in `tick()`, and `remove(id, delete_files)`.
- It always downloads the whole torrent today. librqbit 9.1 has `AddTorrentOptions::only_files`, `list_only` and `Session::update_only_files`.

**Metadata**
- `metadata/tmdb.rs` has search, details and `discover_movies` (used for Calendar), but no popular/trending lists.
- The TMDB key is a DB setting, `tmdb_api_key`, and may be absent.
- `metadata/tvmaze.rs` has `schedule`, `show` and `lookup` and needs no key.

**Tests**
- Fake Torznab servers: `tests/it/monitoring.rs` (`torznab`, `feed`, `torrents()`) and `tests/it/indexers.rs` (`mock`).
- A real local seeder: `tests/it/downloads.rs` (`seed_file`, `torrent_server`, `initial_peers`).

## Goals / Non-Goals
**Goals:**
- Streaming libraries reuse items, metadata, browsing, search, Home, Calendar, progress, the transcoder and imports unchanged.
- File-less items are safe from scans.
- No new crates.
- Background load on indexers is bounded and adjustable.
- No content source ships in the repo.

**Non-Goals:**
- Mixed libraries (folders plus indexers) and one item drawing on several sources.
- Usenet, debrid and addons.
- Music.
- Prefetching ahead of playback (e.g. the next episode).

## Decisions

1. **A source column, not a new kind.**
   - **Change:** `libraries.source TEXT NOT NULL DEFAULT 'folders' CHECK (source IN ('folders','indexers'))`, added with `ALTER TABLE … ADD COLUMN` (SQLite allows a CHECK on an added column with a constant default, so no table rebuild). A streaming library keeps kind `movies` or `shows`.
   - **Why:** parsing, age rules, quality-profile defaults, imports, Keep a copy targets and all the web kind maps work as they are.
   - **Alternative rejected:** a fifth kind `streaming`. It forces the CHECK rebuild (as 0034 did for `wanted`) and touches about 25 kind switches. It would also hold movies and shows mixed, which the library page, sort and Calendar don't expect.

2. **Streaming libraries are never scanned.**
   - `scan::request` and the scheduler, watchers and due-scan query skip `source = 'indexers'`, and `POST …/scan` answers `409`. This is enforced in one place, the scanner's library loader, so `remove_orphans` can never run on them.
   - A guard test: scan a streaming library through every entry point and check its items survive.

3. **Catalog writer: `acquire/catalog.rs`.**
   - **Adding a title:** `add_title(state, library_id, Provider) -> item_id`.
     - It inserts the item with `match_key` set to the provider ref (`tmdb:603`, `tvmaze:169`), so the `items_identity` unique index gives "once per library".
     - It sets `external_ids` and `provider_id`, and `metadata_status = 'pending'`, so **the existing metadata agent fills it** (details, artwork, people, rating). No second metadata path.
   - **Shows:** after the metadata agent matches a show, a catalog step creates season and episode items from TVmaze episodes (`tvmaze::show_details` already lists them). It re-syncs on each metadata refresh, inserting new episodes and never deleting ones that have progress.
   - **Provider lists:**
     - New `tmdb::list(http, key, language, path, page)` for `/trending/{movie,tv}/week`, `/movie/popular`, `/movie/top_rated`, `/movie/now_playing`, `/movie/upcoming`, `/tv/popular`, `/tv/top_rated` and `/tv/on_the_air` (10 pages each).
     - TMDB shows map to TVDB ids through `external_ids`, then to TVmaze ids through `tvmaze::lookup`, so show items use the same provider as folder libraries.
     - Without a key, shows use `tvmaze::schedule` for 7 days and movies take no list titles.
     - A daily refresh per library, run by its own background runner (`catalog::Catalog`: one run per library at a time, started at creation and checked hourly), **not** the monitor's queue: a run takes minutes of provider calls and would hold up RSS grabs and imports. The last refresh is stored in the library's `last_scan_at`, unused otherwise for streaming libraries.
     - TMDB → TVmaze show mappings are remembered in `catalog_names` (`tmdb:<id>`), so later refreshes don't look them up again.
   - **RSS:** `rss()` keeps its one empty-query feed fetch. After matching `wanted`, each release that isn't wanted is parsed. For each streaming library of the matching kind it is looked up through metadata search (movie: `tmdb::search_movies` with title and year; show: `tvmaze::search_shows`), and only an exact normalised-title match (year ±1 for movies) adds a title.
     - Lookups are cached per normalised name for 7 days, in a `catalog_names` table, so a busy feed costs at most one lookup per new name.
     - shortcut: the cache only grows; the planned cleanup is to drop names older than 30 days.
   - **On demand:** `POST /libraries/{id}/titles` calls `add_title`, then queues an immediate check.

4. **Availability as data, visibility as one column.**
   - **Table:** `availability(item_id PK → items ON DELETE CASCADE, state 'pending'|'available'|'unavailable', release_title, download, info_hash, size, quality, seeders, indexer_id, checked_at, next_check_at, misses)`.
   - **Column:** `items.unavailable INTEGER NOT NULL DEFAULT 0`, set on top-level items of streaming libraries while not available. `pending` counts as unavailable in listings, but a pending title's own page opens for anyone who can see the library ("Checking sources…"), so whoever added it — or added it again — can follow it.
   - `item_visible` gains `AND {item}.unavailable = 0`. Every list, search, count, Home, Calendar and `present` query already goes through it, so hiding is one line.
     - Only top-level items carry the flag; seasons and episodes keep `unavailable = 0`. Browsing reaches them through their show, which 404s while hidden. An episode already in someone's Continue watching stays there when its show becomes unavailable, which is fine: Play searches again. That avoids a parent join on every query.
     - The admin "Not available" filter is a listing parameter that drops the condition for admins.
   - **Alternative rejected:** `NOT EXISTS (availability …)` in `item_visible`. It joins on every query and couples every listing to streaming.

5. **The availability checker** (`acquire/availability.rs`, in the monitor queue).
   - **Queueing:** its own runner (`availability::Checker`, not the monitor's queue: searches take time) runs every 5 minutes, when a title is added, and when the metadata agent finishes a batch (`metadata.updated`), since a title is searched by the ids matching gives it. It takes due, matched titles (`next_check_at <= now`), oldest first, 20 per run.
   - **Searching:** for each title it calls `search_all` with ids (movie: imdb or tmdb plus runtime; show: tvdb plus season of the latest aired episode when known), judges the results with the library's profile (the `WANTED_COLUMNS` coalesce logic, applied to the library's own profile) and keeps the best accepted torrent release with seeders at or above the profile minimum (1 when unset).
   - **Schedule:** new titles 1 h; available 7 d; unavailable 1 d → 7 d → 30 d (by `misses`).
   - **Search budget:** an in-memory token bucket per indexer, `searches_per_hour` (column, default 60), with backoff state on the engine (`Indexers::admit(id, Origin::Background)`).
     - `search_all` gains an `origin` argument. `Background` skips indexers that are resting or over budget; `Person` always searches but spends a token.
     - Backoff: on error, 1 min doubling to 6 h; on 429 or an unsolved challenge, 1 h or `Retry-After`.
     - The state isn't persisted: after a restart buckets start full. shortcut: a restart loop could exceed the budget; persisting the last search time per indexer would fix that.

6. **Playback by item** (`POST /items/{id}/playback`, `api/stream_items.rs`).
   - **Resolving:** check access (`visible_item` + library source `indexers`), then:
     1. Take the kept release, or search with `Origin::Person` when it is older than 24 h or missing.
     2. `resolve_link` and `Engine::add(NewDownload { purpose: Stream { item_id } })`.
     3. Reuse an existing download with the same infohash: a second viewer or the next episode of a pack.
   - **Picking the file:** wait for metadata (`connecting` state); select the file (largest video for a movie, or `release::parse(name)` season/episode match); `update_only_files([file])` (union with files already selected); then `prepare_stream` and `media::probe(url)` until it answers (`buffering`); then `decide` and `transcoder.start(user, -(download_id), …)`. These are the same calls as `api/downloads.rs:372`, factored into a shared `start_torrent_playback`.
   - **Fallback:**
     - A 60 s watchdog per attempt moves to the next accepted release (up to 3).
     - The judged list is cached for the request, so one search serves all attempts.
     - A release that failed this way gets `misses + 1`; after 3 misses the title is re-checked.
   - **Progress events:** `item.stream` on the existing event bus; the web player listens while it waits.
   - **The response:** it is the existing session response, so the player, subtitles and progress reporting are unchanged.
   - **Waiting:** the HTTP request stays open until playing or failed. The server times out at 3 minutes, and the client shows the events meanwhile.
     - Alternative rejected: a separate "prepare then play" two-step API. It needs client polling, and gains nothing since the events already report progress.

7. **Stream downloads in the `downloads` table.**
   - Added columns: `purpose TEXT NOT NULL DEFAULT 'download' CHECK (purpose IN ('download','stream'))`, `item_id`, `last_played_at`. Stream rows have no `wanted_id`, so `import::pending` ignores them.
   - Seeding rules apply as for grabs (indexer overrides), and `tick()` already handles them.
   - **Cleanup:** an hourly `Job::StreamCache` removes, with `delete_files`, stream downloads that are not in an active transcoder session, whose `seeding_done()` holds, and that are idle 3 days or over the cache cap (oldest `last_played_at` first).
   - **Settings:** `stream_cache_days` (3) and `stream_cache_gb` (50) are server settings, shown under Advanced on the download settings page.

8. **Keep a copy.**
   - `POST /items/{id}/keep { library_id, scope: item|season }` (admins). It finds or starts the stream download, sets `purpose = 'download'`, sets `only_files` to the kept files (the whole season's episode files when scope is season, matched by `release::parse`), and sets `library_id`.
   - It then relies on the existing destination import: `set_destination` + `import` (downloads.rs:230/290) already import manual downloads into a chosen library on completion. `import::pending` is extended to downloads with a `library_id` and no `imported_at`.
   - "In <library>" on the streaming page is a lookup through `items/present` against folder libraries.

9. **Web.**
   - **`LibraryFields`:** a *Where* choice (`Choice`), shown for movies and shows when the server has an enabled indexer (from `GET /indexers`, admins only).
     - Indexers hides the folder picker and shows the catalog switches. The notice is a checkbox confirmed each time a streaming library is created (no server setting: creating one is rare, and repeating the notice errs on the side of caution).
     - `LibraryDialog`'s download and template sections are hidden for streaming libraries.
   - **`LibraryCard` / `LibraryStatus`:** source-aware text ("Streaming · 1,240 titles"). There is no scan status.
   - **Title page:**
     - the "Streams" badge with quality and seeders from a new `stream` field on `ItemDetail` (state, quality, seeders, checked_at);
     - Play calls `/items/{id}/playback` when the item has no files and its library is streaming;
     - Keep a copy sits in the item menu.
   - **Discover, Search, Calendar:** "Add to <library>" in the `DiscoverTile`/`CalendarEntry` menus and on the not-here title page (NotHere). It is shown when a visible streaming library of the title's kind exists (libraries list now carries `source`).
   - **Player:** `MediaPlayer` listens to `item.stream` events while its start request is pending and shows the states in its loading overlay.

10. **Legal posture:**
    - No list, indexer or tracker ships with the core.
    - Streaming libraries need an indexer the admin added, and the one-time notice.
    - Library access governs who streams.
    - Private-tracker seeding rules are kept through the existing per-indexer rules, and cleanup waits for them.

## Risks / Trade-offs
- **Load on trackers and bans:** budgets, backoff and RSS-first discovery limit it. Cached results mean pages never search. Older titles can show a stale "available" for up to 7 days; Play re-searches after 24 h, and fallback covers dead releases.
- **Start latency:** typically 5–60 s depending on seeders and magnet metadata. Mitigations: prefer well-seeded releases (seeders are part of the choice after the profile score), the event-driven progress UI, and reusing cached downloads.
- **Catalog size:** about 1–3k titles per library from lists. Metadata and artwork go through the existing agent and artwork storage, and the first fill takes minutes because the agent's own pacing applies.
- **RSS name matching:** noisy names can add a wrong title. Exact-title matching and the year window reduce this, and the availability check by id then hides titles that don't really have releases.
- **Disk use:** streams cache whole files; the cap and idle cleanup bound it, and seeding rules can keep data longer on private trackers.
- **`item_visible` change:** it touches every listing. Covered by tests that a folder library's listings are unchanged and that unavailable items are hidden from each endpoint (items, search, home, calendar, present).

## Migration Plan
- Migration `0039_streaming_library.sql` (foreign keys off, as in `db::open`):
  - `ALTER TABLE libraries ADD source`, plus the catalog switches `catalog_lists`, `catalog_rss`;
  - `ALTER TABLE items ADD unavailable`;
  - `CREATE TABLE availability` and `CREATE TABLE catalog_names`;
  - `ALTER TABLE indexers ADD searches_per_hour`;
  - `ALTER TABLE downloads ADD purpose, item_id, last_played_at`.
- All of it is additive: existing rows default to folders / download / visible.
- Rollback: an older binary ignores the new columns and table. A streaming library would look like an empty folder library, which an older server would scan with no folders, and so its items would be removed. Document this: delete streaming libraries before downgrading.

## Open Questions
- How large the default lists should be (10 pages each), and the 60/hour budget: to be tuned after a week on a real indexer. Both are settings, so this doesn't change the design.
