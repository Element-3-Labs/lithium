## Why
In the desktop app, an update found from About shows only a line of text there; the way to install it is a note in the corner, easy to miss or already gone. The person should be able to install from the page where they asked.

## What Changes
- The About page of the desktop app shows **Install and restart** next to Check for updates when a newer version is found. It installs the same way as the note (progress in the note, then the app restarts).
- The note still appears when a check finds an update.
- Other apps are unchanged: they can't install updates themselves, and About says where the update comes from.

## Capabilities
### Modified Capabilities
- `about-page`: Check for updates from About (desktop scenario).

## Impact
`apps/web/src/pages/about.tsx`, `apps/web/src/lib/desktop.tsx` (exports the installer), `tests/e2e/desktop-updates.mjs`, the install docs on the website.
