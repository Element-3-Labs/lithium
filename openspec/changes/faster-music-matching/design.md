# Design

## Context

`Agent::run` (`metadata/mod.rs`) takes pending items in batches of 50 and calls `process` on each one after the other. For an album, `candidates` runs one MusicBrainz search (`musicbrainz::album_candidates`). Then `apply` downloads the Cover Art Archive cover (about 2 s), compresses it, extracts its palette and pre-renders three widths, all before the next item starts. `musicbrainz::get` waits on `Http::musicbrainz_limit` once, but `Http::json` retries 503/429 answers without going through the limiter.

Measured on a real library: about 2,237 albums took more than four hours, at best 35 albums a minute. MusicBrainz currently sheds load globally (`x-ratelimit-zone: global`): 1 lookup in 3 and most searches get a 503.

The in-progress `discover` change adds `musicbrainz::artist_albums(http, mbid)`: one browse request for an artist's albums and EPs (100 at most), newest first.

## Goals / Non-Goals

**Goals:**
- Keep MusicBrainz busy at its one request per second, never above it.
- Fewer MusicBrainz requests per album.

**Non-Goals:**
- Paging through artists with more than 100 albums and EPs: their remaining albums use the search.
- Changing when or how artwork is stored.

## Decisions

**1. Process a batch four items at a time, inside the agent's task.**
`run` drives the batch with `futures_util::StreamExt::for_each_concurrent(4, …)` over `&self`, so nothing is spawned and errors stay per item, as today. The per-run caches become `tokio::sync::Mutex<HashMap<…>>`. Each cache lock is held across its fetch, so two episodes of one show, or two albums of one artist, never fetch the same list twice.
- *Alternative:* a separate cover-download queue (like `artwork_pass`). Rejected: it needs a new pending state, and colours would appear only after the queue catches up. Four items at a time gets the same overlap without that.
- Four is enough to cover a ~2 s cover download per 1 s MusicBrainz slot. TVmaze (2/s) and TMDB are already safe with several requests in flight.

**1b. Waves by kind, and no items of a library being scanned.**
A batch runs in waves, in the batch's order: artists, movies and shows first, then albums, then seasons and episodes. An album then always finds its artist's id, and a season its show's match. A run also skips the items a running scan has added: the scanner reports when each scan starts, and requests a run when it finishes. The library's other items keep being matched, because scans of big libraries take minutes even when nothing changed. Without this, a run could take a movie the scan had inserted but not yet linked to its NFO, and search for it by file name. That race already existed, and running four at a time made it more likely.

**2. Album candidates from the artist's albums, cached per run.**
In `candidates`, an album whose parent artist has a provider id gets the artist's albums from a per-run cache filled by `musicbrainz::artist_albums`. Only those whose title fits (title points of at least 40, the "title differs" threshold in `scoring`) are kept, through a new `scoring::title_fits`. Browse results have no relevance score, so all get the same popularity, and the title and year decide. When nothing fits, it falls back to `album_candidates` (the search) as today. The confirmation pass for albums matched before uses the same path, so it costs no search either.
- *Alternative:* keep the search and add the browse only for the confirmation pass. Rejected: the search per album is the main cost.

**3. Retries go through the limiter.**
`Http::json` gets a sibling, `Http::json_limited(request, &RateLimit)`, that waits on the limiter before the first send and before every retry. `musicbrainz::get` and the TVmaze getter use it instead of waiting once themselves. `json` keeps its signature for TMDB and ListenBrainz, so their callers don't change.

## Risks / Trade-offs

- [Four writers on SQLite at once] → The pool already has a 5 s busy timeout, and the API writes alongside the agent today.
- [Concurrent edits: `discover` is changing `metadata/mod.rs` and `musicbrainz.rs` right now] → Apply this change after `discover` is committed, reusing its `artist_albums`.
- [Browse results may carry fewer genres than search results] → Checked in task 2.2. If they do, add `inc=genres` to the browse request.
