## 1. Server
- [x] 1.1 `migrations/0095_markers.sql`: markers and `markers_checked` on media files
- [x] 1.2 `markers.rs`: chapters, fingerprints (FFT, 16 band bits, four phases), shared stretches, the job; woken after scans
- [x] 1.3 `markers` in `POST /files/{id}/playback`; regenerate `@lithium/api-client`
- [x] 1.4 Unit tests in `markers.rs`; `tests/it/markers.rs` with episodes made by FFmpeg

## 2. Players
- [x] 2.1 Web `MediaPlayer` and the Apple TV player use the session's markers (Skip intro, Skip credits, Up next at the credits)
- [x] 2.2 e2e: `apps/web/tests/e2e/skip-intro.mjs`

## 3. Website
- [x] 3.1 A "Skip intro and credits" entry in the catalog, and a point on the streaming feature page
