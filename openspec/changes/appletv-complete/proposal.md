## Why
The Apple TV app covered the web's TV mode up to its first screens, but the web moved on: radio libraries and music radios, music sent to speakers, remote control between the person's apps, voice commands, playlist sharing and smart playlists, Find subtitles, new-title filters, listening history, About, Sponsor and Share. On Apple TV these were missing, placeholders, or crashed (a station opened the video player). This change closes the gap for everything a person (not an admin) can do in the web's TV mode.

## What Changes
- **Radio**: a radio library's "Made for you", square station and radio tiles with their count, live stations in the bar (LIVE, country and genres, previous/next station), music radios that refill themselves, "Start radio" in a music title's menu and by voice.
- **Speakers**: Play on… sends the music queue to a speaker or DLNA TV; the cast bar is its remote.
- **Your other apps**: the TV reports what it shows and plays and obeys the person's other apps and agents; it lists and controls the other apps.
- **Voice**: Speak a command (Siri dictation into a field), with the web's understanding and replies; holding Play/Pause opens Search.
- **Playlists**: Share…, Edit details…, smart playlists with the rule editor.
- **Player**: Find subtitles….
- **Settings**: Notifications → New titles filters, Music apps → Listening history.
- **Menu**: About {version} (no Check for updates: the App Store updates the app), Sponsor Lithium and Share Lithium with QR codes.
- **Live updates**: Requests, a library and a playlist reload on server events.
- **Several servers**: the TV can sign in to several servers and merges them as the web does.
- The app's version is Lithium's release version.

## Capabilities
### Modified Capabilities
- `tv-apps`: the Apple TV app offers the web TV mode's personal features listed above.

## Impact
`apps/appletv` (most screens, `lib/queue.ts`, `lib/events.ts`, `lib/cast.ts`, `lib/remote.ts`, `lib/voice.ts`, `lib/session.tsx`), `packages/core` (remote-control commands and sponsor checkout moved there from the web, re-exported by it), `apps/web/tests/e2e/appletv.mjs`. No server change.
