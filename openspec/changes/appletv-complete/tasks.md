## 1. Radio and speakers
- [x] 1.1 Live stations in the bar; station and radio tiles; the radio library's count and Made for you (first focus).
- [x] 1.2 Music radios: `/radio/next` refill, kept across restarts; Start radio in the menu and by voice.
- [x] 1.3 Play on… speakers and DLNA TVs, the cast bar.

## 2. Other apps and voice
- [x] 2.1 One server event connection (`lib/events.ts`) for casting, remote control and live reloads.
- [x] 2.2 Report and obey app commands; Your other apps lists and controls the others.
- [x] 2.3 Speak a command; hold Play/Pause for Search; stations and radios by name.

## 3. Personal features
- [x] 3.1 Playlists: Share…, Edit details…, smart playlists and the rule editor.
- [x] 3.2 Find subtitles…
- [x] 3.3 New titles filters, Listening history.
- [x] 3.4 About, Sponsor, Share Lithium; the app's version from the release.
- [x] 3.5 Live reloads on Requests, a library and a playlist.
- [x] 3.6 Several servers at once: Home, Search, a title's copies, seasons and the sidebar ("Movies · Sam's server") merge them; settings, playlists, requests and voice stay on the first server in use (`shortcut:` notes), as their data syncs per server.

## 4. Checks
- [x] 4.1 `pnpm --filter appletv typecheck && pnpm --filter appletv test`, core and web typecheck.
- [x] 4.2 In the tvOS simulator (signed in through the test defaults, driven by app commands): Home, the radio library and its first focus, a station playing, a radio refilling, voice Start radio, Your other apps with another app, About, Notifications, Music apps, Playlists, a playlist, a movie playing (it started paused: fixed), two servers (sidebar, Servers, Search, a second server's library and posters, a renamed server).
- [ ] 4.3 `apps/web/tests/e2e/appletv.mjs` and `appletv-parity.mjs`: XCUITest can't attach to tvOS simulators with Xcode 26.5 on macOS 27.2 ("unable to connect to com.apple.instruments.deviceservice.lockdown"); run them once Xcode is updated.
