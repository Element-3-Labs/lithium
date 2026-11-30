# Tasks

## 1. Server

- [x] 1.1 `POST /me/devices`, `PATCH /me/device`, `POST /links`, `POST /links/claim` (`api/links.rs`), with tests (`tests/links.rs`) and the regenerated API client. Verify: `cargo test --test links --test api`.

## 2. Web UI

- [x] 2.1 Settings → Servers → "Link a device" (choose servers, mint tokens, leave the bundle, show the code, the address and a QR code); connect page → "From another device" (code, plus address when needed; add all servers; rename this device on each). Verify: e2e: a second browser context claims the bundle and lists both servers; the code fails a second time.
