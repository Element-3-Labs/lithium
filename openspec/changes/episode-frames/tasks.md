# Tasks

## 1. Episodes stop taking provider images

- [x] 1.1 `process_show_child` drops episode images, `store_artwork` never keeps provider artwork for episodes, and a migration clears episode remotes and colours and queues stored ones for the artwork pass. Verify in `tests/metadata.rs`: matched episodes download no image
- [x] 1.2 Library status says "Matching N items" for non-movie libraries. Verify with `pnpm --filter web typecheck`

## 2. Frames on request

- [x] 2.1 `poster_url` and colours for episodes in `api/items.rs`; the image route makes, caches and serves the frame (two at a time) and falls back to the show's backdrop, remembering failures. Verify in `tests/metadata.rs`: an episode's poster is a JPEG frame of its file (needs FFmpeg, like the other FFmpeg tests), its colours are the season's, and an unreadable file serves the show's backdrop
- [x] 2.2 Run `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` and verify everything passes
