## Why
"Keep offline" didn't work in the iPhone and iPad app: its copies went to the web view's own storage
(OPFS), which WebKit doesn't keep reliably for big files, and whose files play from blob URLs.

## What Changes
- The iPhone and iPad app keeps offline copies as plain files in its own folder (not in iCloud backups),
  downloaded natively (resuming what's there) and played by the web view from Capacitor's file URLs,
  which answer range requests. Copies the web view kept before are cleared; the next sync fetches them
  again into the app's folder.
- Browsers and the TV apps keep the web view's storage; the desktop app keeps its own files.

## Impact
- iOS: `apps/ios/ios/App/App/SceneDelegate.swift` (`OfflinePlugin`: put, cancel, bytes, remove, usage, link).
- Web: `lib/offline/store.ts` (`CapacitorStore`).
- e2e: `tests/e2e/offline.mjs` covers the store's behavior in Chrome; the iPhone's store is checked in the simulator.
