# The seekbar glides to the next song, and the record is heard to stop

## Why
At another song the seekbar's handle jumped back to the start, which broke the line of "Audio spectrum" that leads to it. And the record of "Vinyl" slowed to a stop in silence, while on a real turntable that is something you hear.

## What Changes
- At another song, the seekbar and its handle go from where they were to the new song's place in 0.3 s, eased in and out: in the full-screen player, the music bar (and the line along its top when it's narrow), the tray's player, and on the Apple TV. The line of "Audio spectrum" stays at the handle all the way.
- With "Vinyl" on screen, pausing slows the song down with the record, its pitch falling, and playing lets it gather speed again. The song itself is heard, not a sample.

## Capabilities
### Modified Capabilities
- `web-ui`: the glide; the record's sound
- `tv-apps`: the glide on the Apple TV, not the sound yet

## Impact
- Core `trackGlide.ts`; web `useTrackGlide.ts`, `Scrubber.tsx`, `SpectrumLine.tsx`, `MusicBar.tsx`, `platter.ts`, `platterWorklet.ts`, `turntable.ts`, `equalizer.ts`, `MediaPlayer.tsx`; Apple TV `Scrubber.tsx`, `lib/trackGlide.ts`
- The sound needs Web Audio's worklets: not on the iPhone and the Apple TV (the system plays the song), nor in a browser on a plain HTTP address, nor on old TVs. There the song pauses at once, as before.
