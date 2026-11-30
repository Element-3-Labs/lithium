# Tasks

## 1. Server
- [x] 1.1 Migration `0029_thumbnails.sql`; `analysis` module with the worker (startup, scan finished, prioritize) and thumbnail making; orphan cleanup. Verify: `cargo test` with tile/count unit tests.
- [x] 1.2 `GET /files/{id}/thumbnails` and `/files/{id}/thumbnails/{n}`, registered in the router and OpenAPI. Verify: `tests/thumbnails.rs` makes sheets for a generated video, checks 404-then-200, the sheet bytes, and that another user's hidden file gives 404.

## 2. Player
- [x] 2.1 The scrubber tooltip shows the tile for the hovered time (per-server image URL, token in app mode). Verify: Playwright hover shows the preview image.
