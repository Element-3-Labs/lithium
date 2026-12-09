## Why

The website's API reference marks admin-only endpoints by scanning the server's Rust source for `require_admin()?;` at the top of a handler. That guess misses checks made in shared helpers (10 endpoints, among them the server settings and station logos) and breaks silently when code moves.

## What Changes

- The server marks admin-only operations itself: `x-admin: true` in the OpenAPI document.
- Admin-only handlers take an `Admin` guard that refuses anyone else before the request is read further, with its own message ("Only the server's owners and admins can do this").
- A server test calls every operation as a regular person and requires the marks to equal what is refused, so they can't drift.
- The website reads `x-admin` and drops its source scan.

## Impact

- `crates/lithium-server`: `auth.rs` (`Admin`, `ADMINS_ONLY`), 151 handlers, `api/mod.rs` (`ADMIN_ONLY`, the mark), `tests/it/api.rs`.
- `apps/site`: `lib/openapi.ts` and the API pages.
- A refused admin-only request now carries a `detail`; its status (403) is unchanged.
