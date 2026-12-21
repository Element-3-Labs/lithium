# Tasks

## 1. Server
- [x] 1.1 `home_address` setting (validated) and `home_address_found` in `/settings/server` (`api/server_settings.rs`), with tests.
- [x] 1.2 `/cast/lan` returns the setting first (`api/cast.rs`).

## 2. Shared
- [x] 2.1 `findHome` in `packages/core/src/homeAddress.ts`, with tests.

## 3. Apps
- [x] 3.1 Web: `address`/`home` on the server entry, kept as given (`lib/servers.ts`); checks in `lib/homeAddress.ts`; the events socket follows the address (`lib/events.ts`), started with the app.
- [x] 3.2 Web: "Address on your home network" in Server → Name and access.
- [x] 3.3 Apple TV: the same entry fields (`lib/servers.ts`), checks at start and on coming to the front (`lib/session.tsx`).

## 4. Website
- [x] 4.1 A catalog entry and a line on the remote-access/streaming feature page.

## 5. Checks
- [x] 5.1 e2e `apps/web/tests/e2e/home-address.mjs`: sets the address, sees the app switch, takes it away, sees the app go back.
- [x] 5.2 `cargo clippy`, server tests, `pnpm typecheck && pnpm test`.
