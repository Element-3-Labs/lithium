# Music without a cover in the full-screen player

## Why
A song without a cover showed a grey square with a note, on a plain dark ground: the largest thing on the screen said nothing.

## What Changes
- In the full-screen player, music without a cover (none, the one the server draws, or a picture that can't be loaded) shows the Lithium logo bouncing in the cover's place, a tribute to the idle DVD player. The background shows through its square, and from each side it touches a soft light leaves that point through the background, the way the logo was going; a corner, met every 71 seconds, sends a larger one.
- The blurred cover behind is replaced by slow smoke in the logo's colours, and the player takes Lithium's own colours.
- Both move only while the song plays. Under reduced motion, all is still.
- The server's admins can give it a logo of its own (Settings → Server → Player logo), shown to everyone in place of Lithium's.
- A choice at the cover's bottom left, shown like "React to the music" and kept on the device: "Covers" (the default, the logo only for music without one) or "DVD-like logo" (always the logo). Made as a list, for more animations later.
- Tiles, lists and the music bar keep the drawn cover.

## Capabilities
### Modified Capabilities
- `web-ui`: the full-screen player without a cover; the Player logo setting
- `tv-apps`: the same player on the Apple TV
- `server-api`: the player's logo

## Impact
- Server: `api/player_logo.rs`, migration 0123 (one row)
- `packages/core/src/noCover.ts`; web `player/NoCover.tsx`, `NowPlaying.tsx`, `styles.css`, `settings/PlayerLogoSection.tsx`; Apple TV `music/NoCover.tsx`, `NowPlaying.tsx`
- Pictures made by `scripts/smoke.mjs`
- Android TV and Fire TV play music in the native player, which shows no cover: nothing changes there
