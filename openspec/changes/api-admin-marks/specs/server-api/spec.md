# Spec Delta

## MODIFIED Requirements

### Requirement: OpenAPI document
`GET /api/v1/openapi.json` SHALL return an OpenAPI 3.1 document that describes every `/api/v1` HTTP endpoint the server exposes, including request and response schemas. Each operation that needs a token SHALL carry `x-scope`: the narrowest API token scope (`read`, `control`, `manage` or `full`) that may call it, by the same rules the server enforces. Each operation only owners and admins may call SHALL carry `x-admin: true`, and no other operation SHALL.

#### Scenario: Document matches the API
- **WHEN** a client fetches `/api/v1/openapi.json`
- **THEN** the response is a valid OpenAPI 3.1 document
- **AND** it describes the health endpoint with its response schema

#### Scenario: Scopes
- **WHEN** a client reads the document
- **THEN** `GET /api/v1/libraries` has `x-scope: read`, `PUT /api/v1/items/{id}/progress` has `control`, `POST /api/v1/libraries/{id}/scan` has `manage`, `POST /api/v1/users` has `full`, and `GET /api/v1/health` has none

#### Scenario: Admin marks match what is refused
- **WHEN** a regular person calls each operation of the document
- **THEN** exactly the operations marked `x-admin: true` answer 403 with the detail "Only the server's owners and admins can do this"
