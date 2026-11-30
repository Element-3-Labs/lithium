# Tasks

## 1. Server
- [x] 1.1 Migration `0031_share_activity.sql`; `share_activity` on the user and in `PATCH /me`. Verify: `tests/home.rs`.
- [x] 1.2 `GET /home` (top, recent, next, rediscover) and `sort=added` on library items, with `latest_per_show` unit test. Verify: `cargo test --test home`.

## 2. Web
- [x] 2.1 `lib/homeSections.ts` (device store) and `lib/home.ts` (merge across servers), with unit tests. Verify: `pnpm test`.
- [x] 2.2 Home rows, badges, Customize home, newest-first shelves; "Show what I watch to others" in Settings → Account. Verify: `tests/e2e/home.mjs` in Chrome and WebKit.
