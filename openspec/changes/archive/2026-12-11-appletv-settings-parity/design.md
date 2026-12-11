## Context

The Apple TV app (Expo, react-native-tvos) mirrors the web's TV mode. Its settings came in `appletv-settings`, which left out what needed typing secrets, several servers or a sync engine. Since then the TV got several servers (`ServerScope`, `useServers`) and app control (`lib/remote.ts`).

## Decisions

- **Per-server pages**: a `perServer(Screen)` wrapper reads `?server=<key>` (default: the primary server), and renders the page inside `ServerScope`, keyed by the server so choosing another remounts it, as the web's `keyByFullPath`. The "Settings for" pills replace the param in place (`router.setParams`), as the web's `replace` links; the section pills `router.push`, carrying `?server`.
- **Typing secrets**: channel fields, token names and the ListenBrainz token use the system text field: tvOS's keyboard, Siri dictation, and the iPhone's keyboard (and its paste) when one is near. A secret shown (a new token, a music app password) is read off the screen or scanned from its QR code.
- **Sync** (`lib/settingSync.ts`): only this TV's own settings (`setting:ratings`, `setting:crossfade`, `setting:home`), not the web's whole engine (history, Favorites, playlists stay each server's). Per person (the profile's uid, or `''` for the account holder), each setting has a stamp; per account (`<server>#<user>`), a cursor and the newest stamp seen of each setting. A round reads each server's entries after its cursor, applies any newer than the TV's, and gives each server the TV's newer ones. Rounds run at start, when the servers in use change, on `me.synced`, and a few seconds after a change. Subtitle size is left out: it lives in the player, another change's.
- **Equalizer**: saved with `GET`/`PUT /api/v1/me/equalizer` on the primary server. The TV lists the presets' names (`lib/equalizer.ts`, the web's ids): the equalizer's code is being moved by the change that applies it on the server, so this one doesn't touch the web's. The TV doesn't shape the sound yet: the card says so until the server applies the curve for Apple TV (a `TODO` marks the line).
- **Profiles**: as the web's `lib/profiles.ts`: the family merged from every server in use, saved on each with that server's libraries.
- **Shared code**: the channel kinds and payloads move to `@lithium/core`; the web's module re-exports them under their old names.

## Risks / Trade-offs

- A long secret typed on a TV is slow without an iPhone near: the web stays the easier place, and the dialog says where it's from.
- The sync's cursors start at 0: the first round reads the account's whole history once (paged), then only what changed.
