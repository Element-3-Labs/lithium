# Tasks

## 1. Artist poster fallback

- [x] 1.1 Add a shared `poster_url(alias)` SQL helper in `api/items.rs` (an artist without a poster falls back to its newest album with one) and use it in `api/items.rs`, `api/stats.rs`, `api/matches.rs` and `library/mod.rs`. Verified by `music_matches_artist_and_album_cover`: the artist's `poster_url` equals the album's and serves 200
- [x] 1.2 Run `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` and verify everything passes
