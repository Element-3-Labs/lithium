## 1. Server
- [x] 1.1 `src/together.rs`: groups in memory (codes, members, playing state, buffering, idle end)
- [x] 1.2 `api/together.rs`: start, join, change, leave, get, invitees, invite; forwarding over links and the relay
- [x] 1.3 Tests in `tests/it/together.rs`; regenerate `@lithium/api-client`

## 2. Apps
- [x] 2.1 Core: `followGroup`, `togetherMembers`, `togetherCode`, with tests
- [x] 2.2 Web: Watch together in the title menu, Join a group (menu and palette), invite toasts, the player's sync and group button
- [x] 2.3 Apple TV: the same, in its title menu, sidebar menu, player and controls
- [x] 2.4 e2e: `apps/web/tests/e2e/together.mjs`

## 3. Website
- [x] 3.1 A "Watch together" entry in the catalog, and a point on the streaming feature page
