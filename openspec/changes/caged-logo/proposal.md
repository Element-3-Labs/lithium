# A caged logo in the full-screen player

## Why
The logo shown in the cover's place goes from side to side on a fixed way, as on an idle DVD player: even on the beat, it looks mechanical. And its lights are as strong in a quiet verse as in the chorus.

## What Changes
- The logo is held in the cover's square as in a cage: it drifts at random about the middle, and every drum throws it at a wall.
- The lights are as strong as the song is there: faint in its quiet parts, whole in its main one, never brighter than before.
- With "React to the music" off, or without drums, it only drifts: no wall, no light. Corners have nothing special any more.
- "DVD-like logo" becomes "Caged logo". The choice kept on a device stays.

## Capabilities
### Modified Capabilities
- `web-ui`: the full-screen player without a cover, its animation choice, the player logo setting
- `tv-apps`: the same on the Apple TV

## Impact
- `packages/core/src/beat.ts`, `noCover.ts`, `drums.ts`; web `player/NoCover.tsx`, `styles.css`; Apple TV `music/NoCover.tsx`; the website and DESIGN.md
- Builds on `queue-cover`, which changes the same requirement: archive that one first
- No server work: how strong the song is comes from what the device already reads of it. A live station, or a song over 10 minutes, isn't read ahead: its lights have one strength
