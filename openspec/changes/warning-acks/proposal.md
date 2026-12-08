# Proposal

## Why
Home's "Needs fixing" banner only goes away once a warning is fixed. Some warnings describe a deliberate choice (backups kept on the server's own disk, a public name not set up yet), so an admin who has read one has no way to stop seeing it.

## What Changes
- Each line of the banner gets a **Got it** button. It hides that warning for this person, on every device, while the warning reads the same.
- A warning that changes (a new error text) or goes away and comes back shows again. Other admins still see it until they press Got it themselves.
- Server: `POST /server/warnings/ack {kind, text}` (owners and admins), and `GET /server/warnings` leaves out the caller's acknowledged warnings. Migration `0078_warning_acks.sql`.

## Capabilities

### Modified Capabilities
- `server-overview`: Server warnings.
- `web-ui`: Warnings banner on Home.

## Impact
- `crates/lithium-server/src/api/warnings.rs`, `api/mod.rs`, migration 0078, `tests/it/warnings.rs`; `packages/api-client`.
- `apps/web/src/components/ServerWarnings.tsx`; e2e `apps/web/tests/e2e/server-warnings.mjs`.
