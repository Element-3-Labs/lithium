# The full-screen player's scenes alone

## Why
"Waves" and "Night drive" fill the whole screen, but the cover, the names and the controls are always over them. The owner wants to look at the scene alone. "Glow" and the caged logo's reaction to the drums are what makes those two worth choosing, and they were off until found.

## What Changes
- With "Waves" and "Night drive", a button at the screen's bottom right, which fades out while nobody moves, hides everything over the scene (the cover, the names, the seekbar and controls, the arrow that closes the player, and Stop), and shows it again.
- "Glow" is on by default.
- "React to the music" is on by default for the caged logo. The covers have their own choice from now on, still off by default.

## Capabilities
### Modified Capabilities
- `web-ui`: the button; the defaults (in `spectrum-player` and `caged-logo`, not archived yet)
- `tv-apps`: the Apple TV has the defaults, not the button: it has neither scene

## Impact
- Web `NowPlaying.tsx`, `Waves.tsx`, `lib/wavesScene.ts`, `lib/membrane.ts`, `lib/coverGlow.ts`; Apple TV `NowPlaying.tsx`, `NoCover.tsx`, `lib/membrane.ts`, `lib/coverGlow.ts`
- What someone chose for "Glow" is kept. A choice made for "React to the music" is kept for the covers; the logo starts on.
