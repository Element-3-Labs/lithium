# Tasks

## 1. Server

- [x] 1.1 Migration, `User` fields, email and language validation, PATCH me/users; tests
- [x] 1.2 Avatars (upload, read with caching, delete, admin routes); tests
- [x] 1.3 Preferred audio language in the playback decision; tests
- [x] 1.5 Per-user library access: `GET/PUT /api/v1/users/{id}/libraries`; tests
- [x] 1.4 PIN (set/remove with password, admin set), `/profiles`, `/auth/switch`; tests

## 2. Web UI

- [ ] 2.1 `UserAvatar`, Settings → Account (photo, email, languages, PIN), Users and UserDialog (with the libraries they can see), nav
- [ ] 2.2 Profile picker with PIN pad; subtitle preference in the player; Vitest and e2e

## 3. Docs and checks

- [ ] 3.1 README, PRD; fmt, clippy, tests, typecheck, build, e2e
