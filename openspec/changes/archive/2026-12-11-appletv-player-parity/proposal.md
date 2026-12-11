## Why

The Apple TV players don't behave like the web UI's TV mode: holding Down doesn't reach the music bar, the scrubber loses focus to its neighbours while adjusting and the controls hide under it, the Play button loses focus when a song loads, and the full player's buttons and lyrics differ. Neither app shows how far a ⟲ 10 / ⟳ 30 skip went.

## What Changes

- Both apps: a skip bubble ("−10 s" / "+30 s", on the side of the skip, with the time it lands on) that adds up skips made within 800 ms. With the controls hidden, Left/Right skip without showing the controls. The ⟲ 10 / ⟳ 30 buttons, the keys and the system's media controls all go through that skip. The shared tally is in `@lithium/core` (`skipTally`, `skipLabel`).
- Web: the system's "seek forward" defaults to 30 s (it was 10). In TV mode, OK with the controls hidden plays or pauses and shows them.
- Apple TV, everywhere: holding Down goes to the music bar's Play/Pause, except in the video player, the full-screen player, the queue sheet and dialogs. Left and Right stay inside the bar.
- Apple TV scrubber: while it is being adjusted, focus can't leave it sideways, a swipe on the touch surface moves the handle (applied 800 ms after the swipe), and the video's controls stay up. Focus moves and presses count as activity, so the controls don't hide while someone uses them.
- Apple TV music bar: Play/Pause stays the same button while a song loads, so focus survives the song changing. The focused title shows the expand chevron over the cover. A store preview shows the PREVIEW tag. The next songs are warmed on their server, as on the web.
- Apple TV full-screen player: the web's button order (Shuffle, Repeat, Queue, Your other apps, Play on…, Sleep timer, Lyrics, About this song). Lyrics as on the web: always offered for a library song, "Looking for lyrics…" while they are fetched (from LRCLIB through the server when the song has none), "No lyrics found for this song." or "Lyrics can’t be fetched right now.".
- Apple TV queue sheet: focus follows a row moved up or down, and goes to the neighbour of a removed row.
- Apple TV video player: "Your other apps" in the top bar (opens that page), and the web's error screen ("This can’t play right now.", the reason, Try again and Back).

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV players' remote behaviour, music bar, full-screen player, queue sheet and error screen match the web's.
- `web-ui`: the video player shows a skip bubble, skips with hidden controls without showing them, seeks forward 30 s from system controls, and OK with hidden controls plays or pauses in TV mode.

## Impact

- `packages/core/src/player.ts` (+ tests).
- Web: `components/MediaPlayer.tsx`, new `components/player/SkipBubble.tsx`, `components/player/Controls.tsx`, `lib/playerKeys.ts`, `lib/mediaSession.ts` (+ tests), e2e `tests/e2e/player.mjs`.
- Apple TV: `app/play/[file].tsx`, `components/player/{Scrubber,Controls,Overlays}.tsx`, `components/music/{MusicBar,MusicPlayer,NowPlaying,QueueSheet,CastBar}.tsx`, `apps/appletv/README.md`.
- No server change.
