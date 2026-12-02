## Why
The Network shares page lists shares but not whether they work: an admin learns a NAS is down only when a library goes Offline.

## What Changes
- The server keeps each share's health in memory: when it last answered, its last failure and why, and whether a check is running. Real use (scans, playback, change notifications, writes) updates it where every share call passes, and so do checks.
- `NetworkShare` gains `status` (`online` / `offline` / `unknown` / `checking`, `checked_at` in seconds, `error`). `POST /network-shares/{id}/check` signs in and lists the root now. A `share.status` event (the id) follows each change of state. Every share is checked once in the background at start; adding a share counts as answered.
- The page shows each share's status (a dot and words: "Connected · checked 2 min ago", "Can’t connect: <reason> · since 10:42", "Checking…", "Not checked yet"), the libraries using it, and a Check now button; it follows the event live.

## Capabilities
### Modified Capabilities
- `smb-shares`: a share's status.

## Impact
`share/mod.rs`, `api/shares.rs`, `api/mod.rs`, `lib.rs`; web `pages/server/[key]/settings/shares.tsx`, `lib/shares.ts`.
