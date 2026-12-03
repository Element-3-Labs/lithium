# Tasks

- [x] 1.1 Migration 0053; genres read from tags in the background (`library/genres.rs`), albums filled; tests
- [x] 1.2 `GET/PUT /me/equalizer` (validated) and `GET /music/genres`; tests
- [x] 2.1 `lib/equalizer.ts`: presets, `curveFor`, the Web Audio chain; unit tests
- [x] 2.2 MediaPlayer applies the curve; no native HLS with the equalizer on; the context wakes on the first click
- [x] 2.3 Settings → Equalizer card (presets, sliders, own presets, styles)
- [x] 2.4 e2e `tests/e2e/equalizer.mjs` (Chrome and WebKit)
- [x] 2.5 "Use the genre presets": a song's genre preset after the person's styles, before the preset for all music; tests
- [x] 2.6 Genres for all music: MusicBrainz lookups (tags fallback), inherited between artist/album/track, read in parallel, played and queued first; the library spinner (`genres_reading`, `genres.progress`); tests and e2e `tests/e2e/genres.mjs`
- [ ] 3.1 Claudy redeploy (via lithium-75); the user tries it by ear once genres are read
