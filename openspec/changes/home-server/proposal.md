## Why
The app signs in to each server with that server's own account, so "who am I in the app?" changes from one server to the next. A person should sign in once, to their home server, and pick their profile; a computer with no home server should work right away.

## What Changes
- **First launch** offers: connect to my home server (every platform), start on this computer (desktop only: a local server is created, asking only your name), or from another device.
- **Connecting a home server** needs an owner or admin password; the household's people then use the app through "Who's watching?". A plain account can't connect a device. A server with no household gets one.
- **The local server's owner** has a generated password kept in the system keychain: never typed.
- **Sign in to a home server later** (Settings → Household): the local server joins the home household as this computer's server; for each local profile, choose: same as a home person, add as a new person, or remove. History stays on this computer.
- **The server** can leave its household (owner only), so it can join another one, keeping its accounts and their history.
- A server only reachable from the computer that runs it is hidden from the household's other devices, unless shared.

## Impact
- Server: `DELETE /api/v1/household` (`src/api/household.rs`).
- Desktop: keychain commands (`apps/desktop/src-tauri`).
- Web: `pages/connect.tsx`, `pages/setup.tsx`, `pages/profiles.tsx`, `pages/settings/household.tsx`, `lib/household.ts`, `lib/desktop.ts`.
- Opening a server's address in a browser keeps its own login page; friend connections are unchanged; no data is copied between servers.
