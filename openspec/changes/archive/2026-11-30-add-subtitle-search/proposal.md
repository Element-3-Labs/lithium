## Why

PRD FR-14: subtitles are searched and downloaded from OpenSubtitles, matched by file hash and then by title or episode, and fetched automatically for wanted languages after an import. Today playback only offers subtitle tracks embedded in the file. Subtitle files next to the media (`Movie.en.srt`) are ignored, and there is no way to get missing subtitles.

## What Changes

- **External subtitles in playback.** The session's subtitle tracks also list:
  - sidecar files next to the video (`<stem>*.srt|ass|ssa|vtt|sub`), with the language and "forced" read from the name; they are read-only;
  - subtitles downloaded by Lithium.

  They are served as WebVTT and timed for the session, like embedded tracks.
- **OpenSubtitles** (REST API), configured in Settings → Subtitles:
  - an API key, required and write-only;
  - an optional account (username, plus a write-only password) for higher download quotas.
- `GET /api/v1/files/{id}/subtitles/search?language=`:
  - matches by OpenSubtitles file hash first, then by IMDb/TMDB id with season and episode, then by title;
  - results say whether they match the file exactly.
- `POST /api/v1/files/{id}/subtitles` downloads a result. `GET` lists a file's external subtitles. `DELETE …/{subtitle}` removes a downloaded one; files next to the media are never removed.
- **Where downloads go.** Downloaded subtitles are stored in the server's data folder, never next to the media, following the owner's rule that media folders are not changed unless they choose so.
- **Automatic languages.** A server setting lists the languages to fetch automatically (none by default). After an import, Lithium downloads the best match for each listed language the file doesn't already have.
- **UI:**
  - in the player, a "Find subtitles…" entry searches in the viewer's subtitle language (any language can be chosen) and adds the result to the menu;
  - Settings → Subtitles.

Non-goals:
- other providers (addons, PRD §6);
- saving subtitles next to media;
- syncing or shifting timings.

## Capabilities

### New Capabilities
- `subtitles`: external subtitle tracks, OpenSubtitles search and download, automatic languages.

### Modified Capabilities
None. The streaming spec's subtitle requirement still holds: these are additional tracks.

## Impact

- Migration 0022: `subtitles` table (downloaded subtitles).
- New `subtitles` module: sidecar discovery, OpenSubtitles client and hash, language codes.
- `api::stream`: external tracks in sessions and their WebVTT endpoint.
- New `api::subtitles`.
- Import job: automatic languages.
- Settings: OpenSubtitles keys and automatic languages.
- UI: player and Settings → Subtitles.
