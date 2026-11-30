## 1. Server
- [x] 1.1 Migration `0034_music_wanted.sql`: rebuild `wanted` with `album`, add `artist`, add the music profiles, and give music libraries without a profile "Music: Any".
- [x] 1.2 Quality: the audio ladder, labels, and audio quality from release names; parse bitrate and bit depth in `release.rs`.
- [x] 1.3 MusicBrainz `search_albums`, and the artist name on `album`.
- [x] 1.4 `api/wanted.rs`: the album kind (discover, add, entry, releases, library check, monitor).
- [x] 1.5 Indexer: `artist`/`album` on `SearchQuery`, `t=music`, category 3000, audio-search caps.
- [x] 1.6 Monitor: album status, release matching, search and RSS.
- [x] 1.7 Import: plan, destination, upgrades and matching for albums.
- [x] 1.8 Tests: unit tests (parse, ladder, params, names) and an integration test (add → search → grab → import → available).

## 2. Web
- [x] 2.1 The Music tab on Wanted, album search in the add dialog, and the quality profile choice.
- [x] 2.2 Audio qualities grouped in the profile editor.
- [x] 2.3 Typecheck and tests.
