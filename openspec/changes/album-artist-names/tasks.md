## 1. Server
- [x] 1.1 `item_columns()` adds `artist_name` for albums and songs; search drops its own
- [x] 1.2 `tests/it/search.rs` checks an album's `artist_name`

## 2. Apps
- [x] 2.1 Web and Apple TV `PosterTile`: "Artist · Year" under an album
- [x] 2.2 The artist page keeps the year alone; search uses the tile's caption

## 3. Checks
- [x] 3.1 e2e `apps/web/tests/e2e/home.mjs`: Recently added's album names its artist
