## Why

Music plays in a bar along the bottom, and that's all there is: on a phone the bar overflows, can't seek, and tapping the cover leaves for the album page. A music app on a phone needs a player that fills the screen, as Plexamp's does, with the cover large and every control in reach of a thumb.

## What Changes

- A full-screen player for the playing song, on every width: large cover over a blurred copy of it, the title, artist and album (each linking to its page), the timeline, previous / play / next, shuffle, repeat, the queue, "Play on", a sleep timer, the song's details (sound, genres, equalizer, plays) and, from wide windows, the volume. Side by side from 768 px.
- Opened by tapping the music bar's cover or title, swiping the bar up, the `N` key or the palette's "Show the player full screen". Closed by its chevron, Escape, Back (it takes a history entry) or a swipe down on the cover. Swiping the cover sideways skips; up opens the queue. Every gesture has a button.
- Sleep timer: in 15, 30, 45 or 60 minutes (the music fades over the last 10 seconds, then pauses), or at the end of this song or album (the queue moves on, paused). Per device, not kept.
- The whole app takes the playing album's colours while music plays (not on TV); a title page opened since keeps its own.
- The music bar on phones: a progress line along its top, swipes to skip, and only the cover, names, play and next; the rest is in the full player.
- The system's Now Playing gets the artist and album apart.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: the full-screen music player.

## Impact

`apps/web`: `components/player/NowPlaying.tsx` (new), `components/player/MusicBar.tsx`, `components/MediaPlayer.tsx`, `components/QueuePlayer.tsx`, `hooks/useSwipe.ts` (new), `lib/sleepTimer.ts` (new), `lib/nowPlaying.ts` (new), `lib/mediaSession.ts`.
