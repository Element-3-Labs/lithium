## Why
After "Install and restart", the desktop app showed nothing while it downloaded the update (70–100 MB), then restarted. People couldn't tell whether anything was happening.

## What Changes
- The desktop app reports the download's progress to the page (`update-progress`, at most once per percent) and when it starts installing (`update-installing`).
- The update note turns into a progress bar with the percent and sizes, then "Installing Lithium X…" until the restart.
- A failed update says why and offers "Try again".

## Impact
- `apps/desktop/src-tauri/src/updater.rs`; `apps/web/src/lib/desktop.tsx` (renamed from `.ts` for the bar); a unit test. Seen from the update after the release that ships it.
