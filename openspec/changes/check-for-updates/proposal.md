## Why

A person running Lithium 0.4.0's Server app and 0.2.0's desktop app saw no sign of 0.5.1. Both apps look for updates on their own, but:
- the desktop app checks once, at launch. An app that lives in the tray for days never checks again, and the answer is a one-time event the page can miss if it isn't listening yet;
- the Server app checks every 6 hours and says nothing until an update is downloaded.

Neither app shows its version or lets the person check now.

## What Changes

- **Desktop app**: the page asks for updates itself (`check_update`) when it opens and every hour, so the offer can't be missed. Settings › Devices gets an "Updates" card: the version, "Check for updates", and the answer (up to date, a newer version, or why the check failed). The tray gets "Check for Updates…", which checks and answers in a note. Installing still waits for the person's choice.
- **Server app**: checks every hour instead of every 6. Settings shows "Lithium <version>" with "Check for updates" and its answer. The tray shows "Check for Updates…" when no update waits; it opens Settings and checks there. An update found on demand installs like one found on schedule (automatically when idle, if that setting is on).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `desktop-updates`: checks on open, hourly and on demand; the version and the check in Settings and the tray.
- `server-app`: hourly checks; the version and the check in Settings and the tray.

## Impact

- `apps/desktop/src-tauri/src/{updater,tray,main}.rs`, `apps/server-app/src-tauri/src/{updater,tray,main}.rs`
- `apps/web/src/lib/desktop.tsx`, `apps/web/src/pages/settings/devices.tsx`, `apps/web/src/server-app/{App.tsx,preview.ts}`
- e2e: `apps/web/tests/e2e/desktop-updates.mjs` (new)
