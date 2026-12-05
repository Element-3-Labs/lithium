## Why
A download added by hand (a pasted link, an uploaded or dropped `.torrent`) can only be filed as a movie or a TV show. An album has nowhere to go, although the server already imports albums (MusicBrainz) into music libraries for the wanted list.

## What Changes
- The "Add to a library" dialog gets a third choice, **Music**: it searches MusicBrainz albums and lists music libraries.
- `GET /api/v1/releases/identify` guesses `album` for a music release name (an audio bitrate such as `24bit` or `320`, or FLAC, MP3 or Opus with no video resolution or codec), so the dialog opens on Music for those.

## Capabilities
### Modified Capabilities
- `downloads`: a download's destination can be an album in a music library; identify recognizes music releases.

## Impact
- Server: `acquire/release.rs` (music guess), `api/wanted.rs` (identify), `api/downloads.rs` (doc of `DownloadTitle`). Destinations and imports already accept `album`.
- Web: `components/DownloadDestinationDialog.tsx`.
