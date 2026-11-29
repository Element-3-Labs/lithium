# Design: add-direct-play

## Context

Files are indexed in `media_files` with path, size and mtime; scans delete and re-insert a row when a file changes. Access is checked through the item's library (`visible_library`).

## Goals / Non-Goals

**Goals:** standard HTTP semantics for players (range, HEAD, conditional); zero work at scan time; state queries that stay one SQL statement for lists.

**Non-Goals:** probing ahead of time; HLS. Those arrive with transcoding (M4), which will reuse the cached probe.

## Decisions

### D1. Streaming via tower-http `ServeFile`
The handler resolves the file id → path after the access check, then delegates to `ServeFile::new(path).oneshot(request)`. It already implements `Range`, `If-Range`, `HEAD`, `ETag`/`Last-Modified`, `416` and content types (`mime_guess`; `.mkv` → `video/x-matroska`). Missing file → `404` plus `scanner.request(library_id)`.
*Alternative:* hand-written range handling. More code, more bugs; rejected.

### D2. Probe lazily, cache in `media_files.probe`
`0005_playback.sql` adds `media_files.probe TEXT` (normalized JSON). Since a changed file gets a new row, the cache never goes stale. `media::probe(ffprobe, path)` runs `ffprobe -v error -print_format json -show_format -show_streams <path>` with a 30 s timeout, then normalizes to our schema (`MediaInfo`). HDR: `color_transfer` `smpte2084` → `HDR10`, `arib-std-b67` → `HLG`, Dolby Vision from `side_data_list` (`DOVI configuration record`). Program not found → `503`; non-zero exit or no streams → `422`. A per-file mutex is unnecessary: two concurrent first probes both write the same result.

### D3. Config
`Config.ffprobe: PathBuf` (default `ffprobe`), via file key `ffprobe`, `LITHIUM_FFPROBE`, `--ffprobe`.

### D4. Playback state
```sql
user_item_state(user_id → users CASCADE, item_id → items CASCADE,
                position REAL NOT NULL DEFAULT 0, watched INTEGER NOT NULL DEFAULT 0,
                play_count INTEGER NOT NULL DEFAULT 0, last_played_at TEXT,
                PRIMARY KEY (user_id, item_id))
```
Progress is an upsert. "Playable" = `movie`, `episode`, `track`, `video`. Watched on a parent uses a recursive CTE over `items` to collect playable descendants, then one upsert per row via `INSERT … SELECT … ON CONFLICT DO UPDATE`.
Item responses join the state for the current user: the item SQL gains `LEFT JOIN user_item_state s ON s.item_id = i.id AND s.user_id = ?`, and `unwatched_count` is a correlated recursive count for items with children. The item queries therefore take the user id, which all browse handlers already have.

### D5. Continue watching
`SELECT … FROM user_item_state s JOIN items i … WHERE s.user_id = ? AND s.position > 0 AND s.watched = 0 AND <visible library> ORDER BY s.last_played_at DESC LIMIT 20`.

### D6. CI
The workflow installs FFmpeg (`apt-get install -y ffmpeg`). Tests that need FFmpeg generate a 2-second sample with `ffmpeg -f lavfi`, and skip with a printed note if `ffmpeg` is not on `PATH` locally.

## Risks / Trade-offs

- [First info request on a large file over a slow share can take seconds] → Cached afterwards; acceptable for M1. A background probe queue comes with transcoding.
- [Item ids change on some renames, losing state] → Same trade-off as `add-library-scan`; addressed later with stable ids from metadata (e.g. TMDB id).
- [Unwatched counts use recursive subqueries per listed item] → Lists are paged (≤ 500); indexes on `parent_id` keep it fast. Revisit with a materialized count if needed.
