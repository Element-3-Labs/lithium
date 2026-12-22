## Why
Pressing "Skip intro" (or "Skip credits") jumps ahead, then brings up the player's controls over the picture: the person wanted the show, not the controls.

## What Changes
- Skip intro and Skip credits jump without showing the controls, by click, OK or Enter, on the web (every web-based app) and Apple TV. The player keeps the keys.

## Capabilities
### Modified Capabilities
- `web-ui`: skipping keeps the picture clear.

## Impact
- Web `MediaPlayer`, `player/SkipButton`; Apple TV `play/[file].tsx`. e2e `skip-intro.mjs`.
