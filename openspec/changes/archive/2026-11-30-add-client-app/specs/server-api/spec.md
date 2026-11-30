## ADDED Requirements

### Requirement: Cross-origin app requests
The API SHALL answer cross-origin requests from any origin for bearer-token calls, without allowing credentials, so the desktop app and web builds can use it. Cookies SHALL never be accepted cross-origin.

#### Scenario: Desktop app origin
- **WHEN** the desktop app at `tauri://localhost` calls `/api/v1/me` with a bearer token
- **THEN** the response carries `Access-Control-Allow-Origin: *`, and no allow-credentials header
