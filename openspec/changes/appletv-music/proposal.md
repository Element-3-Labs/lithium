## Why

Phase 6 of making the Apple TV app match the web UI's TV mode 1-for-1. The app had no music: every Play, Shuffle, Play next and Add to queue on albums, artists, music libraries, tracks, playlists and Discover previews opened a "Play queue" placeholder page.

## What Changes

- The web's pure queue code moves into `@lithium/core` with its tests, and the web imports it with no behaviour change:
  - the queue's steps (`toEntries`, `previewEntry`, `insertNext`, `append`, `without`, `fromHere`, `moveEntry`, `shuffleAll`, `unshuffle`, `nextIndex`, `previousIndex`, `afterEnd`, `entryLine`, `entryPoster`, `isCurrent`, `restore`);
  - the sleep timer's rules (`sleepIn`, `sleepsAfter`, `sleepGain`, `sleepLabel`, `SLEEP_MINUTES`);
  - the lyrics' `currentLine`;
  - `APPLE_MUSIC`, what the Apple TV's music player asks the server for (MP3, M4A and FLAC files as they are; AAC when converting, since FLAC in HLS plays silent on AVPlayer).
- Apple TV, as the web's TV mode, in its words:
  - **The play queue** on the device, kept in the keychain across restarts (put away and paused, with the song's place), with the web's operations.
  - **Every caller wired:** library Play, Shuffle and ⋯ (Play next, Add to queue); album and artist Play and Shuffle; a track's row (it pauses and resumes when it's the one playing) and its menu; tile menus; playlist Play, Shuffle, Play from here, Play next and Add to queue; the playlist menu's Add to queue; Home's playlist Play; Discover previews. The placeholder page goes.
  - **Playback:** a server session per song (`POST /files/{id}/playback`, `DELETE` when it goes), AVPlayer through react-native-video in audio mode, progress saved every 10 s and on pause, end and leaving. It plays on in the background and shows in the TV's Now Playing (Control Center, the remote's controls). The remote's Play/Pause plays or pauses it outside the video player. A store preview plays its URL.
  - **MusicBar** docked at the bottom of the main column on every page (it slides up in 320 ms and away in 220 ms), with the song, Previous, Play, Next, the timeline, Shuffle, Repeat, Queue and Stop. Pages end clear of it.
  - **NowPlaying** full screen: the cover blurred behind at 35%, the two columns, Play focused; the sleep timer; "About this song"; Lyrics with synced lines that follow the song, OK on a line seeking there.
  - **The queue sheet:** "N up next", Shuffle, Repeat, Save, Clear up next; each song with Play from here, Move up, Move down and Remove, and its menu.
  - **Equalizer:** not on tvOS (AVPlayer has no equalizer); "About this song" says so where the web shows the equalizer.
  - **One thing at a time:** a video pauses the music.
- e2e: `appletv.mjs` plays an album, opens the full player (Play focused), goes to the next song, opens its lyrics when the fixture has them, moves a song in the queue sheet and stops; `appletv-parity.mjs` adds music-bar, now-playing and now-playing-lyrics.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app plays music like the web UI's TV mode: the queue, the music bar, the full-screen player with lyrics and the sleep timer, and the queue sheet.

## Impact

- `@lithium/core` gains `queue.ts` and `APPLE_MUSIC`; the web's `lib/queue.ts`, `lib/sleepTimer.ts` and `LyricsPanel` re-export them, and their pure tests move to core.
- `apps/appletv`: `lib/queue.ts`; `components/music/` (MusicPlayer, MusicBar, NowPlaying, QueueSheet), `Notice`; the callers above; `app.json` turns on background audio (react-native-video's plugin). The `queue` route goes.
- No server change.
