## Why
Wanted, the automatic download list, only handles movies (TMDB) and shows (TVmaze). People want music too. The coming Requests feature lets users ask for albums, and an accepted request must download like any other wanted title.

## What Changes
- Wanted gains a third kind, `album`:
  - albums are found through MusicBrainz (release groups, with the artist);
  - an album is added to a music library and monitored `all` or `none`.
- Indexer searches for albums:
  - use the audio category (3000);
  - use `t=music&artist=&album=` when the indexer supports audio search, otherwise a text search "Artist Album".
- Release names get audio qualities: FLAC 24-bit, FLAC, MP3 320, MP3 V0, AAC, MP3.
- Two new default profiles: "Music: Lossless" and "Music: Any". Music libraries default to "Music: Any".
- Album downloads import every audio file and the cover into `Artist/Album (Year)/`, keeping file names. The album is then matched to its MusicBrainz release group.
- Web:
  - a Music tab on Wanted;
  - album search in the add dialog;
  - a quality profile choice when adding;
  - audio qualities grouped on the profile editor.

## Capabilities
### Modified Capabilities
- `monitoring`: wanted albums.
- `indexers`: audio search and audio release parsing.
- `quality-profiles`: the audio ladder and music profiles.
- `media-import`: album imports.

## Impact
- Migration `0034_music_wanted.sql`: rebuilds `wanted` (CHECK on `kind`), adds the `artist` column and the music profiles.
- Server files:
  - `acquire/{monitor,indexer,release,quality,import}.rs`;
  - `api/wanted.rs`, `api/quality_profiles.rs`;
  - `metadata/musicbrainz.rs`.
- Web files: `pages/server/[key]/wanted/*`, `components/WantedAddDialog.tsx`, the quality profiles page.
