## 1. Scanning

- [x] 1.1 Season folders in other languages and after a show's name; season number from the folder's end (`library/parse.rs`)
- [x] 1.2 Show from the show folder in a season folder, or from the folder a file named after it is in (`parse_episode`)
- [x] 1.3 `artist_key` (accents, "The", featured artists) for scans and linked servers' music (`scan.rs`, `linked/music.rs`)

## 2. Merging

- [x] 2.1 `library/merge.rs`: `merge_item` (children, files, watch state, ratings, playlists, collections, plays, downloads…), `regroup` for shows and artists, `same_artists` by MusicBrainz id
- [x] 2.2 Regroup at the end of every scan; the MusicBrainz merge after an artist is matched
- [x] 2.3 Tried on a copy of a real server's database: every merge checked

## 3. Matching

- [x] 3.1 `musicbrainz::tagged_artist`: automatic artist matching keeps results the tag names

## 4. Tests

- [x] 4.1 Unit tests: episode names (Bluey, Dexter Saison3, Saison/Staffel, a folder of several shows), `artist_key`, `names_artist`
- [x] 4.2 Server tests: `scan::a_show_named_two_ways_is_one_show_and_older_duplicates_merge`, `scan::an_artist_tagged_with_a_guest_joins_the_artist`, `metadata::an_artist_is_not_matched_to_another_name`
- [x] 4.3 e2e `apps/web/tests/e2e/one-of-each.mjs` in Chrome: each show and artist once, with all their seasons and albums
- [x] 4.4 Website: the library scanning text says how shows and artists are grouped
