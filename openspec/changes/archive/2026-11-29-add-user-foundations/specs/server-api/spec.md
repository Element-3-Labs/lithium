## MODIFIED Requirements

### Requirement: Health endpoint
`GET /api/v1/health` SHALL respond `200` with a JSON body containing:
- `status` (`"ok"`);
- `version` (server version);
- `server_id`;
- `server_name`;
- `public_key`.

It SHALL respond `503` with `status` `"degraded"` when the database is unreachable.

#### Scenario: Healthy server
- **WHEN** a client calls `GET /api/v1/health` on a running server
- **THEN** it receives `200` and a body with `status` `"ok"`, the server version, server ID, server name and public key
