# Tasks

## 1. Household and checklist

- [x] 1.1 `addServer` in `lib/household.ts` and "Add a server" in Settings → Household; unit test with fetch stubbed.
- [x] 1.2 Checklist steps in `packages/core/src/setup.ts` and `SetupBanner` (household, other servers, devices, outside access, downloads, Plex); unit test of `setupSteps`/`nextStep`.

## 2. Wizard and welcome

- [x] 2.1 Wizard household step (its own compact rows: name, PIN, kids limit; the settings editor keeps its per-server libraries) (createHousehold with the account password kept in memory, people saved); the wizard's steps by mode.
- [x] 2.2 Wizard Plex step reusing the connections page's `PlexCard` (shown open); done screen listing what's left.
- [x] 2.3 Welcome: the four choices on `/connect`; e2e `tests/e2e/first-launch.mjs` in Chrome and WebKit.

## 3. This computer only

- [ ] 3.1 Tauri `start_server(shared)` remembered in the app data folder; loopback and no discovery when not shared; "Share with your other devices" restarts it; checked by hand with `lsof`.
