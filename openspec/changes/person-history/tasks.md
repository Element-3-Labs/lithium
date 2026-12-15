## 1. Server
- [x] 1.1 `migrations/0092_play_device.sql`: `device` and `method` on plays
- [x] 1.2 `record_progress` takes the caller's session; `record_play` saves the device and the method
- [x] 1.3 `GET /api/v1/stats/people/{id}` (admins) and `top_devices` in the activity; tests in `tests/it/stats.rs`
- [x] 1.4 Regenerate `@lithium/api-client`

## 2. Web
- [x] 2.1 History page `pages/server/[key]/people/[id].tsx`; links from Top viewers and Users; Top devices panel
- [x] 2.2 e2e: `apps/web/tests/e2e/history.mjs`

## 3. Website
- [x] 3.1 A "History of each person" entry in the catalog, and a point on the server feature page
