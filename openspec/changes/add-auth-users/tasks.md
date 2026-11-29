# Tasks

## 1. Foundations

- [ ] 1.1 Add migration `0002_users.sql` (users, sessions, one-owner index) and extend `ApiError` with BadRequest/Unauthorized/Forbidden/Conflict/TooManyRequests; verify migration and problem-body unit tests pass
- [ ] 1.2 Implement `auth` module: Argon2id hash/verify (spawn_blocking, dummy hash for unknown users), token generation + SHA-256 hashing, credential validation; verify unit tests for hash round-trip, token format, and username/password rules

## 2. Sessions and access control

- [ ] 2.1 Implement session resolution (bearer or cookie), `CurrentUser` extractor, the `require_auth` middleware and the public/protected router split; move `/events` behind it; verify tests: events and `/me` return 401 without credentials, health and openapi stay public
- [ ] 2.2 Implement setup (`GET/POST /setup`), login (token + cookie, uniform 401), logout, `GET/PATCH /me`; verify tests: setup once then 409, concurrent setup creates one owner, bearer and cookie both work, logout revokes, unknown user vs wrong password bodies identical
- [ ] 2.3 Implement sign-in throttling (D6); verify a test: 10 failures then correct password gets 429 with Retry-After, and success resets the counter
- [ ] 2.4 Implement devices list/revoke and password change (revokes other sessions); verify tests for revoking another device, 404 on another user's session, wrong current password 403

## 3. User management

- [ ] 3.1 Implement `/users` list/create/read/update/delete with role rules; verify tests: user gets 403, owner creates user who can sign in, case-insensitive duplicate 409, role owner rejected, admin cannot edit owner, password reset and delete revoke sessions, owner and self cannot be deleted

## 4. Docs and integration check

- [ ] 4.1 Document authentication (setup, tokens, cookie, roles) in `crates/lithium-server/README.md`; verify the documented curl flow works against a running server
- [ ] 4.2 Verify the OpenAPI document lists every new endpoint with a bearer security scheme, and `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` pass
