## 1. Shared code

- [x] 1.1 The queue's pure steps, the sleep timer's rules and `currentLine` move to `@lithium/core/src/queue.ts` with their tests; the web re-exports them (`moveEntry` as `moved`, `currentEntry` as `current`).
- [x] 1.2 `APPLE_MUSIC` capabilities in core.

## 2. Apple TV

- [x] 2.1 `lib/queue.ts`: the store and the web's actions, `playableOf`, kept in the keychain (items trimmed), the song's place restored once.
- [x] 2.2 Callers: library Play, Shuffle, ⋯; album and artist Play, Shuffle, ⋯; track rows (current one pauses) and menus; tile menus; playlist page, playlist menu, Home's playlist Play; Discover previews. The `queue` placeholder route goes.
- [x] 2.3 `MusicPlayer`: per-song sessions (`APPLE_MUSIC`), AVPlayer audio-only, progress every 10 s and on pause, end and leaving, background audio and Now Playing (react-native-video's `showNotificationControls`, `enableBackgroundAudio`), the remote's Play/Pause, the sleep timer's fade and its end-of-song/album stop.
- [x] 2.4 `MusicBar`: docked in the main column, slides 320/220 ms, Down reaches it; pages pad 8 rem under it.
- [x] 2.5 `NowPlaying`: blurred cover at 35%, two columns, Play focused, Close, Stop, sleep timer, Lyrics (synced, followed, OK seeks), "About this song" with the equalizer unavailable.
- [x] 2.6 `QueueSheet`: "N up next", Shuffle, Repeat, Save, Clear up next; rows with Play from here, Move up, Move down, Remove, and the row menu.
- [x] 2.7 A video pauses the music; Menu closes the full player and the sheet, also over Home.

## 3. Checks

- [x] 3.1 `pnpm typecheck && pnpm test`
- [x] 3.2 tvOS simulator build (Release, `appletvsimulator`)
- [ ] 3.3 `apps/web/tests/e2e/appletv.mjs` passes with the music flow: play an album, the bar with its title, the full player with Play focused, Next, Lyrics when the fixture has them, the queue sheet's Move up, Stop. Not run in this change: the simulator was reserved for checking phases 3–5; the coordinator runs it after them. The script parses (`node --check`).
- [ ] 3.4 `apps/web/tests/e2e/appletv-parity.mjs` adds music-bar, now-playing and now-playing-lyrics side by side. Not run, for the same reason. The script parses.

## Remaining differences

Deliberate, or until a later phase:

- No volume control or mute: the TV's remote sets the volume.
- No song card on focusing the bar's title (its facts are in "About this song"), no app picker (controlling other apps), no Select in the queue sheet (each row has Remove), no dragging.
- The next song isn't prepared ahead and there is no crossfade: each song starts its own session when its turn comes.
- Now Playing on the TV shows title, artist and album without artwork (the server's images need the session token, which AVPlayer's Now Playing can't send), and its skip buttons move 15 s (react-native-video's), not to the next song.
- A video in the queue plays from its title page in the video player, the queue put away; the web plays it in the queue's own player and goes on after it.
- The equalizer's "not available" line is in "About this song"; the Settings pages (where the web shows the equalizer) come with appletv-settings, which reuses `EQUALIZER_UNAVAILABLE`.
- Messages the web shows as toasts ("Nothing to play here.", errors) show for 4 s at the bottom of the screen.
- Menu while adjusting the full player's timeline puts the player away (the seek still applies).
