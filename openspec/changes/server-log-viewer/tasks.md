## 1. Server
- [x] 1.1 `logbuffer.rs`: a second buffer (5,000 lines from INFO up) with line ids and the spans' fields; one layer fills both; `after(id)`; unit tests
- [x] 1.2 `GET /api/v1/server/logs?after=` for admins (`api/logs.rs`); tests in `tests/it/diagnostics.rs`
- [x] 1.3 Regenerate `@lithium/api-client`

## 2. Web
- [x] 2.1 `lib/logs.ts`: level, area and word filters and the text export, tested in `tests/logs.test.ts`
- [x] 2.2 `pages/server/[key]/logs.tsx`: live list, filters, Copy, Download; Logs in the Server settings group
- [x] 2.3 e2e: `apps/web/tests/e2e/logs.mjs`

## 3. Website
- [x] 3.1 A "Logs in the app" entry in the catalog's Server section, and a point on the server feature page
