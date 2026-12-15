## 1. Server
- [x] 1.1 `migrations/0096_parental_tags_hours.sql`: `blocked_tags`, `allowed_tags`, `schedule` on users
- [x] 1.2 `parental.rs`: periods, tag cleaning, `limits_filter` (age, blocked and allowed tags) and `may_play_now`
- [x] 1.3 Every age-filtered query uses `limits_filter`; playback, streams, offline copies, Jellyfin and Subsonic check the hours
- [x] 1.4 `PATCH /users/{id}` and `PUT /me/profiles/{uid}` take the limits; profiles sync them
- [x] 1.5 Tests in `tests/it/parental.rs`; regenerate `@lithium/api-client`

## 2. Apps
- [x] 2.1 `@lithium/core` `parental.ts` (drafts, bodies, period names) with tests
- [x] 2.2 Web: `ParentalLimits` in the user dialog and the profile editor
- [x] 2.3 Apple TV: `ParentalLimits` in the profile editor (no user administration there)
- [x] 2.4 e2e: `apps/web/tests/e2e/parental-controls.mjs`

## 3. Website
- [x] 3.1 A "Tags and viewing hours" entry in the catalog, and a point on the sharing feature page
