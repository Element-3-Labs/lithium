## Why
Saving a settings form (Download settings, for one) shows nothing on the button: it stays "Save", and success was a toast in a corner that is easy to miss, especially on a TV. People can't tell whether their change was saved.

## What Changes
- Every settings save button (the web's Settings, Server settings and settings dialogs; the Apple TV's settings screens) reads **Saving…** with a spinner while the request runs, then **Saved** with a check for 2 seconds, then its own label again. A failed save goes straight back, and the page shows its error as before.
- While saving, the button ignores presses but keeps the keyboard or remote focus (it isn't natively disabled); screen readers hear "Saving…" and "Saved". The button keeps its width, and the spinner holds still with reduced motion.
- The success toasts of those forms go (the button says it now). Forms that close on save (a profile, a channel, an indexer, a model) keep their toast, if they had one, and show Saving… until they close.

## Capabilities

### Modified Capabilities
- `web-ui`: settings save buttons show their progress.

## Impact
- Web: `hooks/useSaving.ts`, `components/SaveButton.tsx`, and the settings pages and dialogs that save (Release rules, `quality.tsx`, is left for later: it's being rewritten).
- Apple TV: `lib/useSaving.ts`, `components/SaveButton.tsx`, settings screens (account, languages, devices, profiles).
- e2e: scripts that waited for the removed toasts wait for the button's "Saved".
