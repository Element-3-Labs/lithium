## 1. Server
- [x] 1.1 `migrations/0091_activity_log.sql`
- [x] 1.2 `audit.rs`: the logged routes (`ACTIONS`), naming what a call acts on, `record` (with the 90-day pruning); unit tests
- [x] 1.3 `require_auth` records the listed calls that succeed; `start_session` and `login` record sign-ins and failures
- [x] 1.4 `GET /api/v1/server/activity-log` (admins), plays read from `plays`; tests in `tests/it/activity_log.rs` (every listed route exists)
- [x] 1.5 Regenerate `@lithium/api-client`

## 2. Web
- [x] 2.1 `pages/server/[key]/activity-log.tsx`: by day, kind and person filters, Show older; Activity log in the People settings group
- [x] 2.2 e2e: `apps/web/tests/e2e/activity-log.mjs`

## 3. Website
- [x] 3.1 An "Activity log" entry in the catalog's Server section, and a section on the server feature page
