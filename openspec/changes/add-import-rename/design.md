## Context

`downloads` rows carry `wanted_id`, `season` and `episodes`. The engine knows each torrent's files once its metadata is resolved (`handle.with_metadata(|m| m.file_infos)`, relative to `handle.output_folder()`). The scanner turns files into items, and `Agent::match_exact` matches an item to a known provider id.

The owner's rule is that media files are never altered unless they chose it.

## Decisions

### Trigger and queue

Imports run on the monitor's queue (`Job::Import(id)`), so they never race with searches. Jobs are queued:
- on `download.completed`: the monitor subscribes to the event bus;
- at startup and on each RSS tick, for any linked, finished download with neither `imported_at` nor `import_error`;
- by `POST /downloads/{id}/import`, which clears `import_error`.

### Picking files

`Engine::files(id)` lists absolute paths and sizes from the torrent's metadata. If the engine doesn't have the torrent, it falls back to walking `<downloads dir>/<name>`.

Video files pass the library's `is_media` rule, which already skips samples.
- **Movie:** the largest video.
- **Episodes:** each video whose name parses to an episode that the download targets (a pack targets the whole season). A single video in a single-episode download is that episode, even when its name tells nothing.

Subtitles (`srt`, `ass`, `ssa`, `sub`, `vtt`) whose name starts with the video's stem go with that video.

### Destination

The library's folder is taken in this order:
1. the folder holding the existing item's files, when the movie or show is already in the library: the first path component under its library folder, when it is a directory;
2. otherwise the library's first folder, plus `Title (Year)` for movies or `Title` for shows;
3. for shows, plus `Season NN`, or `Specials` for season 0.

The file name is the original, unless `rename_imports` is on. Then a template is applied:
- `movie_template`, default `{title} ({year}) - {quality}`;
- `episode_template`, default `{show} - S{season}E{episode} - {episode_title} - {quality}`;
- `{season}` and `{episode}` are zero-padded;
- the extension is kept;
- subtitles keep their language suffix.

Unknown tokens stay as typed. Path-unsafe characters (`/\:*?"<>|` and control characters) are removed, and names are capped at 180 bytes.

If the destination exists with the same size, it is treated as already imported. Otherwise a ` (2)`… suffix is added. Lithium never overwrites.

### Transfer

`std::fs::hard_link` is tried first. On any error (another disk, or a filesystem without hard links), the file is copied to `<dest>.lithium-part` and then renamed, so a half-copied file never appears in the library. Each file is recorded in `imported_files(path, library_id, download_id, wanted_id, season, episode, size, mtime, imported_at)`.

The source is only read. A hard link shares content with the seeding file, so the library copy must never be written to. Lithium never writes to media files.

### Upgrades

When `replace_upgrades` is on and a target already had files of lower quality, each older file is deleted only when:
- it is in `imported_files`, and
- its current size and mtime match the ledger.

Its subtitles in the ledger go with it. Anything else is left alone. Size plus mtime is the "unchanged" test because hashing multi-GB video would be slow. Editing a file in place changes the mtime.

### After import

The library is rescanned (`scanner.request` + `wait_idle`). Then the item owning the first imported path is found:
- for a movie, the item itself;
- for an episode, its show.

If that item isn't matched to the wanted entry's provider id, `match_exact` runs with that id, so a new title never depends on a title search.

`downloads.imported_at` is set, and `wanted.changed` is published. Any failure stores `import_error`, and the import is not retried automatically.

### Status

A download covers its target while `state != 'failed' AND imported_at IS NULL`.

## Risks

- **Hard links share content with the seeding copy.** A tool that edits files in place (some taggers) would also change the seeded data. Lithium itself never writes to media files; this is noted in the README.
- **Copying is slow on a different disk.** The copy runs in the background, and progress is coarse: one job per download.
