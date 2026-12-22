## Why
When an episode ends, the player plays the next one at once, or stays on a black frame if Up next was cancelled; Back after the credits just closes the player. People binge-watching want, as in Plex, a screen that shows the episode they finished and the next one, focused, so one press plays it.

## What Changes
- A post-play screen, on the web (desktop, browser, iPhone, the TV web shells) and Apple TV, for an episode with a next one: the finished episode (dimmed, "Watched") and the next episode as a large thumbnail with a Play icon, focused.
- At the natural end it counts down 10 s and plays the next one, unless Up next was cancelled; any key, touch or remote press stops the count.
- Back (Esc, Close, Menu) once the episode counts as watched (past the point "Up next" shows) pauses and opens the post-play screen without a countdown; Back there closes the player.
- The Up next card during the credits stays. Queued videos keep playing on; Android's native player is unchanged.

## Capabilities
### Modified Capabilities
- `web-ui`: Up next and episodes.

## Impact
- `packages/core/src/playerTime.ts` (`episodeDone`); web `MediaPlayer`, `player/PostPlay`, `player/useCountdown`; Apple TV `play/[file].tsx`, `player/PostPlay`.
- e2e `apps/web/tests/e2e/player.mjs`; website catalog and streaming page.
