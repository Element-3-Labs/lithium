## Why
Picking the folders of a first library (setup, or "Start on this computer") only links to Server settings → Network shares for media on a NAS. Following it leaves setup halfway, and on a server set up from the welcome screen that page isn't reachable yet.

## What Changes
- "You’re all set" celebrates with confetti in the theme's colours (the accent, its tints, the foreground), skipped when motion is reduced.
- Setup's last step becomes "Bring what your other apps know", tagged Optional: Plex, Sonarr, Radarr and Lidarr, as on the Connections page, with "Skip for now" until one is connected.
- Setup's services step ("Posters, info and subtitles") offers every keyed service: TMDB (Recommended), OMDb, TheTVDB and OpenSubtitles (Optional), each with what it brings and a link to get a key. Only the keys typed are saved.
- System folders (per OS), the disk's root, apps' settings folders and Lithium's own data folder can still be chosen; once one is, a message above the picker says it isn't a good place for media, and why.
- The folder picker greys out folders the server can't read (permissions): they can't be opened or chosen, and an info button says why, on hover or focus. The server's folder listing gives the reason.
- Setup's folder step can make several libraries before going on: "Add, then another" keeps the step open with a fresh form (on a kind not used yet) and lists the libraries added; "Add and continue" (or "Continue" with an empty form) goes on.
- Above the folder picker, a **Network shares** button opens a dialog with the server's shares: add one (address, sign-in, test), edit or check one, remove one not in use. The same list and form as Server settings → Network shares.
- Closing the dialog lists the shares again in the picker's "Where", so a new share's folders can be picked at once.
- Works everywhere the library fields show: setup and the library dialog.

## Capabilities
### Modified Capabilities
- `libraries`: the folder listing says which folders can't be read, and why.
- `web-ui`: the setup wizard can add several libraries.
- `smb-shares`: shares can be managed from the library's folder picker.

## Impact
- New `apps/web/src/components/NetworkShares.tsx` (moved from the settings page, which now wraps it).
- `apps/web/src/components/LibraryFields.tsx`: the link becomes the button and dialog.
- New `apps/web/src/components/Confetti.tsx`.
- `apps/web/src/pages/setup.tsx`: the library step's list and buttons.
- `apps/web/tests/e2e/first-launch.mjs` and `smoke.mjs`: the new buttons.
- `apps/web/tests/e2e/streaming.mjs`: looks for the button instead of the link. Server: `api/filesystem.rs` (an `unavailable` reason per folder, Unix only; a `warning` per folder and for the listed one), its test, and the generated API client.
