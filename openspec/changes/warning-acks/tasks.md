# Tasks

- [x] 1.1 Migration `0078_warning_acks.sql`; `POST /server/warnings/ack`; `GET /server/warnings` leaves out the caller's acks and drops acks of warnings that are gone.
- [x] 1.2 Server test `tests/it/warnings.rs`: ack hides for that person only, users get 403, a changed or returning warning shows again.
- [x] 1.3 Regenerate `packages/api-client`.
- [x] 1.4 Home banner: a "Got it" button per line (removed at once, back with a toast if the request fails).
- [x] 1.5 e2e `server-warnings.mjs`: Got it hides the public-name line, still hidden after a reload.
