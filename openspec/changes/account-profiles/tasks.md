# Tasks

## 1. Server
- [x] 1.1 Migration 0074: `users.profile_of`, households turned into profiles (uids, `profile:` entries), household tables and columns dropped; upgrade test in `db.rs`
- [x] 1.2 `User.profile_of`; profiles can't sign in, link devices or make tokens
- [x] 1.3 `api/profiles.rs`: list, put, delete, open a session, the holder's PIN; caps by the holder
- [x] 1.4 `api/household.rs` and its routes removed; health without `household`
- [x] 1.5 `api/users.rs`: profiles can't be edited alone; holder changes cap their profiles; `api/avatars.rs`: a family sees its avatars
- [x] 1.6 `sync.rs`: `profile:<uid>` and `setting:pin` entries
- [x] 1.7 `tests/it/profiles.rs` replacing `household.rs`; OpenAPI and the api client regenerated

## 2. Apps
- [x] 2.1 `lib/profiles.ts` replacing `lib/household.ts`; user sync keys a profile's device settings by its uid
- [x] 2.2 One "Who's watching?" (`pages/profiles.tsx`), nav, command palette (`?pick=<uid>`), You
- [x] 2.3 Settings → Profiles replacing Household; setup step "Profiles"; connect without "home server"; JoinHome removed
- [x] 2.4 Server → Users: profiles under their holder, not editable alone, deleting a holder lists them
- [x] 2.5 Apple TV switcher on the new endpoints

## 3. Docs and tests
- [x] 3.1 PRD FR-17; site doc "Profiles" replacing "Household"; references updated
- [x] 3.2 e2e: `profiles.mjs` (two servers, a kid with one library and age 12, a PIN, a second device, Users), replacing `household.mjs` and `home-server.mjs`; `hubs-profiles.mjs` and the other scripts that used households updated
