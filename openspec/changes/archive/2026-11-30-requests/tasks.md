## 1. Server
- [x] 1.1 Migration `0035_requests.sql`: `users.requests` and the `requests` table.
- [x] 1.2 `RequestPermission` on `User`, editable through `PATCH /users/{id}`.
- [x] 1.3 `api/requests.rs`: search, create, list, accept, refuse, withdraw, seen; `request.changed` events.
- [x] 1.4 Home `available` row.
- [x] 1.5 `tests/requests.rs`: permissions, waiting and answers, auto accept, already wanted and already here, privacy, and the Home row.

## 2. Web
- [x] 2.1 The Requests page (search, choose, message, "What you asked for") and the sidebar entry.
- [x] 2.2 The server's Requests section with Accept, Accept… and Refuse, plus the pending count on its pill.
- [x] 2.3 The Requests permission in the user dialog.
- [x] 2.4 Home: the "Now available" row, Dismiss, and the Home settings toggle.
- [x] 2.5 e2e `requests.mjs` (Chrome and WebKit).
