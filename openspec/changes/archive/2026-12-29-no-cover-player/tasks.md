# Tasks

- [x] 1.1 Shared path, timing and logo size (`packages/core/src/noCover.ts`, unit tests)
- [x] 1.2 The pictures (`scripts/smoke.mjs`)
- [x] 2.1 Web: the bouncing logo, the smoke, the player's own colours
- [x] 2.2 Server: `/player/logo` (get, set, remove, image), with tests in `tests/it/player_logo.rs`
- [x] 2.3 Web: Settings → Server → Player logo
- [x] 3.1 Apple TV: the same player
- [x] 2.4 Web and Apple TV: the animation choice at the cover's bottom left, a shared list
- [x] 2.5 Web and Apple TV: lyrics and their messages keep the cover's square, messages centred
- [x] 2.6 Server, web and Apple TV: the player takes the colours of the logo in use
- [x] 2.7 Core, web and Apple TV: each animation declares its own options
- [x] 2.8 Core, web and Apple TV: "React to the music" makes the logo touch a side at every bass drum and slow snare, read from the song on the device (core `drums.ts`, its network made by `scripts/drums-net.py`; Apple TV `SongReader.swift`), and pushes the lights as hard as it hits
- [x] 3.2 Apple TV: checked in the simulator (every drum hit within 8 ms)
- [x] 4.1 e2e: `no-cover-player.mjs`; `now-playing`, `now-playing-gestures`, `now-playing-transitions`, `now-playing-membrane`, `radio` and `server-settings` still pass
- [x] 5.1 Website: catalog entry, a point on the music page, the music guide; DESIGN.md
