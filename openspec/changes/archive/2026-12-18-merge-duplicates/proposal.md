## Why

A library showed the same show or artist several times. Shows were keyed by the episode files' names, so "Bluey.2018.S03E01" and "Bluey.S01E01" in one `Bluey` folder made two shows, and a season folder named "Le laboratoire de Dexter Saison3" was taken for a show. Artists were keyed by the tag as written, so "Céline Dion" and "Celine Dion", "The Fugees" and "Fugees", or "Jessie J ft. Brandy" made separate artists; MusicBrainz then matched them all to the same artist, and nothing merged them. On one real server, 30 artists and a dozen shows appeared more than once, and wrong artist matches ("Pink" taken for Pink Floyd) hid among them.

## What Changes

- A file in a season folder belongs to the show folder above it, whatever the file's own name says. A file right in a folder named after the show (with or without a year) belongs to that folder's show.
- Season folders are also recognised in other languages and after a show's name: "Saison 3", "Staffel 2", "Temporada 1", "Le laboratoire de Dexter Saison3"…
- An artist's key ignores accents, a leading "The", and a featured artist ("feat.", "ft.", "featuring").
- Every scan merges a library's shows and artists that now share a key into one, and artists matched to the same MusicBrainz artist when the tag names that artist first ("Pentatonix & Lang Lang") or reordered ("Ronson, Mark"). Children, files, watch state, ratings, playlists, collections and plays move to the kept row.
- Automatic artist matching only accepts a MusicBrainz artist whose name, sort name or an alias the tag names: "Pink" no longer becomes Pink Floyd, "Artista desconhecido" no longer becomes Oasis.

## Capabilities

### New Capabilities

### Modified Capabilities
- `library-scanning`: show and artist identity, season folders, merging duplicates.
- `metadata`: automatic artist matching checks the name.

## Impact

- Server: `library/parse.rs`, `library/scan.rs`, new `library/merge.rs`, `metadata/mod.rs`, `metadata/musicbrainz.rs`, `linked/music.rs` (same artist key for linked servers' music).
- No API or UI change: the libraries simply list each show and artist once. Existing duplicates merge on the next scan of their library.
