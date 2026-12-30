# Night drive in the full-screen player

## Why
The player's animations stay in the cover's square, or on one line. A road that a car drives on the beat, in the album's colours, makes the whole screen follow the music.

## What Changes
- A fifth choice in the full-screen player, "Night drive": a car seen from behind on an endless road of three lanes, behind the whole player and centred where the cover is.
- Blocks are put on the road ahead from the song's drums, so that the car leaves their lane exactly on the beat.
- Its colours are the album's, or shades of Lithium's orange.
- On the web and in every app made from it. The Apple TV has no web view, so it needs a native drawing: a change of its own, once the look is settled. Until then it doesn't list the choice.

## Capabilities
### Modified Capabilities
- `web-ui`: the night drive
- `tv-apps`: the Apple TV's choice doesn't list it yet

## Impact
- `packages/core/src/drive.ts` (the road, shared), web `player/NightDrive.tsx`, `lib/driveScene.ts`, `lib/driveLight.ts`; a new dependency, three.js, loaded when the animation is chosen
- Builds on `spectrum-player` and `caged-logo`
- No server work: the drums are those the caged logo already reads on the device
