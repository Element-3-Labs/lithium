## Decisions

### Tracks

`SubtitleTrack` gains `external: bool`. External tracks get negative indexes in the session (`-1, -2, …`), so the existing client logic keeps one index space. Their URL is `/playback/{session}/subtitles/x{n}.vtt`. The list is rebuilt from the file at request time, in a stable order: sidecars sorted by name, then downloaded ones by id.

Sidecars are files in the video's folder whose name starts with the video's stem and ends in `srt`, `ass`, `ssa`, `vtt` or `sub`. The language is the first two- or three-letter token after the stem that is a known code; `forced` is the token "forced". Conversion uses `ffmpeg -ss <start> -i <subtitle> -f webvtt -`, the same as embedded tracks.

### OpenSubtitles

Endpoints used:
- `POST /login`: token cached for 23 h;
- `GET /subtitles` with `moviehash`, `imdb_id`, `tmdb_id`, `parent_tmdb_id`, `season_number`, `episode_number`, `query` and `languages`;
- `POST /download` returns a temporary link, which is then fetched.

Every request carries the `Api-Key` header and a User-Agent `Lithium v<version>`, with no personal data.

**File hash:** file size plus the wrapping sum of the little-endian `u64` words of the first and last 64 KiB, as 16 hex digits.

**Search order:**
1. the hash, with the ids when known;
2. without results, the ids with season and episode;
3. without ids, the title (and year).

Results are ranked by hash match, then downloads count.

**Language codes:** Lithium stores ISO 639-2 (`eng`) and OpenSubtitles uses ISO 639-1 (`en`). A table converts the common languages, plus `pt-BR` and `zh-TW`. Other codes are passed as given.

**Errors** keep the provider's message:
- quota exhausted: `429`;
- invalid key: `400` with "check the key in Settings → Subtitles".

### Storage

Files go to `<data>/subtitles/<media file id>/<id>.<lang>.srt`, and rows to `subtitles(id, file_id, language, forced, hearing_impaired, provider, provider_file_id, release, path, added_at)`. A media file's rows are removed with it (cascade); orphan files are removed with the row.

### Automatic languages

The setting `subtitle_languages` is a JSON list of ISO 639-2 codes and defaults to empty. After a successful import, each imported video is searched for each listed language it lacks:
- the file already has the language when an embedded stream, a sidecar or a downloaded subtitle has it;
- only a hash match or an id match is accepted, never title-only;
- failures are logged and never fail the import.

### Access

Search and download need access to the file (the same visibility check as playback), so a viewer can fetch subtitles for what they watch. The quota is the server's. Settings are admin-only.
