# Proposal

## Why
On a TV or from the couch, typing a title is slow. Holding a key or a button and saying "Muse" or "Play Muse" is faster.

## What Changes
- Spoken words, in English or French, become commands: player commands act at once (pause, resume, next, previous, stop); anything else goes to the quick finder, which runs a clear match ("play Muse", "Muse") or shows the choices.
- Listening: ⌥ Space held, or a mic button in the sidebar's icon row, with a pill showing what's heard.
- Speech comes from the browser where it has recognition; the desktop app (on-device, also from other apps), Android and Android TV, and Apple TV (system dictation into a voice field) follow.

## Capabilities

### New Capabilities
- `voice-commands`: understanding spoken commands and where they come from.

### Modified Capabilities
<!-- none -->

## Impact
Core `voice.ts`; web `lib/voice.ts`, the quick finder, `AppNav`, `VoicePill`; later the desktop shell (Speech framework, global shortcut), the Android shell (plugin) and the Apple TV app.
