## 1. Server

- [x] 1.1 `api/warnings.rs`: `GET /server/warnings` (admins), each source; route in `api/mod.rs`
- [x] 1.2 `tests/it/warnings.rs`: public name, a failing indexer, subtitles without a key, empty when nothing, 403 for a user
- [x] 1.3 Regenerate `api-client`

## 2. Web

- [x] 2.1 `ServerWarnings` on Home for owners and admins (every server in use that they manage), links to the settings page
- [x] 2.2 e2e `server-warnings.mjs`: an admin sees the public-name warning and follows it; a user sees none
