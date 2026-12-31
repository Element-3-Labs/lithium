# Waves in the full-screen player

## Why
Behind the full-screen player there is a blurred, still cover. The owner wants the music to move the whole screen, without losing the cover or the controls.

## What Changes
- A new choice in the full-screen player, "Waves": the cover, names and controls stay as they are, and a flight over a dark sea of dots replaces the blurred cover behind them.
- The sea follows the music: ridges on the bass drum, waves of light on the snare, swell and ripples with the rest. The flight is slow over calm music, fast over quick music.
- Its colours are the album's and their complementary ones.
- On the web and in every app made from it. The Apple TV has no web view, so it needs a native drawing: a change of its own. Until then it doesn't list the choice.

## Capabilities
### Modified Capabilities
- `web-ui`: the waves
- `tv-apps`: the Apple TV's choice doesn't list them yet

## Impact
- `packages/core/src/waves.ts`, `albumColor.ts`, `noCover.ts`; web `player/Waves.tsx`, `lib/wavesScene.ts`, `lib/canDrawWaves.ts`, `NowPlaying.tsx`; `hooks/useHearing.ts`, shared with the audio spectrum
- No new dependency, and no server work: the sound is what the audio spectrum already hears on the device
