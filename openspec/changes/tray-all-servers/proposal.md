## Why
The tray's mini player searched only "the active server", which falls back to the first server entry on the device, even one kept without a sign-in (an old address, a household's other server). Its search then went out without an account and showed "The server didn't answer", while the app itself worked.

## What Changes
- The mini player's search (to add or play songs, albums and artists) covers every server the app is signed in to; results come in turns, one from each server, at most 30. It says the server didn't answer only when none did.
- With no server chosen explicitly, key-less calls (the other apps, remote commands) use the first server the app is signed in to, not the first entry.

## Impact
- `apps/web`: `lib/desktopTray.ts`, `lib/servers.ts`, `lib/remote.ts`, tests.
