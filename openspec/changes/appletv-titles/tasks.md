## 1. Shared code

- [x] 1.1 Title page helpers, track formats, stream lines and playlist kinds moved to `@lithium/core` with their tests; the web imports them
- [x] 1.2 The providers' title details (TMDB, TVmaze, MusicBrainz, iTunes) moved to `@lithium/core/src/discover`, configured by each app; their tests moved

## 2. Title page

- [x] 2.1 `title/[ref]`: header (cover shapes, facts, watched pill, scores, stream line, next airing, tagline, overview)
- [x] 2.2 Actions in the web's order: Play / Resume / next episode, Play on…, From the start, Mark watched, Favorite, Later, ⋯
- [x] 2.3 Seasons and albums grid, episode rows, track list; Cast & crew; Details (Advanced)
- [x] 2.4 NotHere: details from the providers, Request to add, request state, Stream now
- [x] 2.5 Tiles link to `title/<ref>`; long press opens the item menu; Add to playlist…
- [x] 2.6 Progress saving and the reload after the player still work

## 3. Fixes

- [x] 3.1 Home's first focus on the first row's first tile
- [x] 3.2 Covers: a failed load is tried again; provider images go without the token

## 4. Checks

- [x] 4.1 `pnpm typecheck && pnpm test`
- [x] 4.2a tvOS simulator build
- [ ] 4.2b `apps/web/tests/e2e/appletv.mjs` passes (not run: after the macOS update, XCUITest cannot attach to the simulator until Xcode's first-launch packages are installed, which needs an admin)
- [ ] 4.3 (not run, same reason) `apps/web/tests/e2e/appletv-parity.mjs`: movie, show, season and album side by side; differences fixed or listed below

## Remaining differences

Deliberate, until a later phase or by product decision:

- No server admin on the TV (decided): no Fix match, monitoring switch, match warning, Delete or other admin-only entries in the menus.
- Streaming-only copies show no Play button: the TV player does not stream from the torrent engine yet (player phase).
- Play on… starts the title on the other screen; there is no remote for it afterwards (AirPlay/remote control is a later phase).
- Music Play, Shuffle, Play next, Add to queue and NotHere previews open the "Play queue" stub: the TV has no audio queue yet.
- No Download / offline entries: tvOS keeps no offline copies.
- No trailer on NotHere titles.
- NotHere albums show no request-state badges on their tiles.
- Stream now on a NotHere title moves to the new item's page instead of waiting in place.
- Focus rings sit 3 pt outside tiles (web: 2 px): tvOS's own focus scale.
