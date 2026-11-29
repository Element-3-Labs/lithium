# Design: add-library-scan

## Context

Builds on `server-core` and `auth-users`: private routes get `CurrentUser`, admins are checked with `require_admin()`, events go through `EventBus`, SQLite via sqlx runtime queries. Specs define behavior; this explains structure.

## Goals / Non-Goals

**Goals:** pure, table-tested name parsing; scans that are cheap to repeat (so the watcher and timer can trigger them freely); one place that decides library visibility.

**Non-Goals:** probing media (ffprobe) or reading video metadata; a generic "sources" abstraction (introduced when a second source type exists).

## Decisions

### D1. Data model (`0003_libraries.sql`)
```sql
libraries(id, name, kind CHECK IN ('movies','shows','music','other'), created_at, last_scan_at, last_scan_error)
library_folders(id, library_id → libraries ON DELETE CASCADE, path, UNIQUE(library_id, path))
library_access(library_id → libraries CASCADE, user_id → users CASCADE, PRIMARY KEY(library_id, user_id))
items(id, library_id → libraries CASCADE, parent_id → items CASCADE, kind, title, sort_title,
      match_key, year, index_number, added_at)
  UNIQUE INDEX (library_id, coalesce(parent_id, 0), kind, match_key)
media_files(id, item_id → items CASCADE, library_id → libraries CASCADE, folder_id → library_folders CASCADE,
            path, size, modified_at (unix seconds), added_at, UNIQUE(library_id, path))
```
One `items` table holds every kind (`movie`, `show`, `season`, `episode`, `artist`, `album`, `track`, `video`) with `parent_id` for the hierarchy. `match_key` is how a re-scan finds the same item: movie `normalized title|year`, show/artist/album `normalized title`, season/episode `number`, track/video `path`. The expression index makes top-level keys unique too (SQLite treats NULLs as distinct). Removing a folder cascades to its files; orphan cleanup then removes empty items.
*Alternative:* one table per kind. More tables and joins for no behavior difference now; rejected.

### D2. Parsing is pure (`library/parse.rs`)
`parse_movie(rel_path)`, `parse_episode(rel_path)`, `parse_music(rel_path, tags)`, `parse_video(rel_path)` take the path relative to the library folder and return plain structs. Regexes are compiled once (`LazyLock`). Movie: clean separators, find the last `(19|20)\d\d` that is followed only by release tags or nothing; title is the text before it with brackets and trailing separators trimmed; else fall back to the parent folder; else the cleaned stem. Episode: `(?i)\bs(\d{1,2})[ ._-]*e(\d{1,3})` or `\b(\d{1,2})x(\d{2,3})\b`. Every rule from the spec has a table test.

### D3. Scanner coordinator
`Scanner` (in `AppState`) owns `Mutex<HashMap<library_id, Pending>>`. `request(library_id)`: if a scan is running, mark it to rerun once; otherwise spawn a task. The task loops while a rerun is pending. The scan:
1. For each folder: `spawn_blocking(walkdir)`. If the root is missing or unreadable, record the error and exclude that folder from removals.
2. Load known files `(path → id, size, mtime)` for the library.
3. New or changed files are parsed (music tags read with `lofty` inside `spawn_blocking`) and imported in one transaction: delete the old file row if changed, upsert the item chain (select-then-insert within the transaction; scans of one library never overlap), insert the file.
4. Known files not seen, under folders that were readable, are deleted. Orphan items are deleted until none remain.
5. Update `last_scan_at` / `last_scan_error` and publish the event.
On startup every library is scanned once.

### D4. Watcher and timer
One `notify::RecommendedWatcher` (recursive) per folder, managed by the scanner. Events are mapped to library ids and debounced: each event resets a 5-second timer per library, then calls `request`. Watchers are re-registered when libraries or folders change. A 1-hour interval requests a scan of every library (covers shares without change events). The watcher can fail to start (e.g. inotify limits); that is logged and the timer still covers the library.

### D5. Visibility in one function
`library::visible_library(db, user, id) -> Result<Library, ApiError>` returns `404` for missing *and* hidden libraries; item endpoints load the item's `library_id` and call it. Lists use one SQL condition: `(? IN ('owner','admin') OR EXISTS (SELECT 1 FROM library_access …))`.

### D6. Folder picker
`GET /filesystem?path=` uses `std::fs::read_dir` on an absolute path, returns directories only, skips names starting with `.`, sorts by name. Default is `dirs::home_dir()`. Admin only, since it reveals server paths.

### D7. API
| Method | Path | Access |
|---|---|---|
| GET/POST | `/libraries` | list: all (filtered); create: admin |
| GET/PATCH/DELETE | `/libraries/{id}` | read: visible; write: admin |
| POST | `/libraries/{id}/scan` | admin, `202` |
| GET/PUT | `/libraries/{id}/access` | admin |
| GET | `/libraries/{id}/items` | visible |
| GET | `/items/{id}`, `/items/{id}/children` | visible |
| GET | `/filesystem` | admin |

`PATCH /libraries/{id}` accepts `name` and `folders` (full replacement); `kind` is immutable.

## Risks / Trade-offs

- [Parsing heuristics will mis-parse some names] → Table tests for common patterns; metadata matching (`add-metadata`) and a manual fix-up UI (later) correct the rest.
- [inotify watch limits on Linux with huge trees] → Watch failures are logged; the hourly scan still works. Document raising `fs.inotify.max_user_watches`.
- [Item ids change when a file's parsed identity changes (e.g. renamed movie)] → Acceptable now; watch state (later) keys on items, and renames that keep title/year keep the id.
- [Large first scans block the DB writer] → Imports are batched in transactions of 500 files.
