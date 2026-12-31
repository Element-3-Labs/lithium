# The audio spectrum in the full-screen player

## Why
The full-screen player can show covers or a bouncing logo. The owner wants a barer one, where the music itself is the picture: the seekbar's line, alive.

## What Changes
- A new choice in the cover's place, "Audio spectrum". The seekbar sits in the very middle of the screen; its line goes on to the left edge, where it bends with the music (bass at the edge, treble towards the bar), in the song's colour. Only the seekbar answers to the pointer, keys or a remote.
- On an upright phone, where the bar fills the width, the line crosses the screen above the title and turns into the bar at the left edge.
- Its option, "Glow", on by default (off until `player-hide-controls`): the line and the bar's played part crackle like an electric current, in a halo of the same colour. The handle stays steady.
- A song whose sound the app can't hear (converted while streaming on an iPhone or Apple TV, or played by another app being controlled) gets a calm, slow wave. Paused, the line is flat; under reduced motion it always is.

## Capabilities
### Modified Capabilities
- `web-ui`: the full-screen player's choice in the cover's place
- `tv-apps`: the same on the Apple TV

## Impact
- `packages/core/src/spectrum.ts`, `noCover.ts`; web `player/SpectrumLine.tsx`, `NowPlaying.tsx`, `Scrubber.tsx`, `lib/equalizer.ts`, `lib/nativeAudio.ts`; Apple TV `music/SpectrumLine.tsx`, `NowPlaying.tsx`
- The iPhone's and Apple TV's audio taps (`SceneDelegate.swift`, `modules/bass-tap`) also tell the sound's bands. An older iPhone app shows the calm wave.
- Android TV and Fire TV play music in the native player, which has no cover area: nothing changes there
