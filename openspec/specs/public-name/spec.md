# public-name Specification

## Purpose
TBD - created by archiving change add-user-foundations. Update Purpose after archive.

## Requirements

### Requirement: Public name
The owner and admins SHALL set a public name for the server (a domain they control) through `PUT /api/v1/settings/server`. It SHALL be validated as a hostname with at least two labels. An empty value SHALL remove it.

`GET /api/v1/settings/server` SHALL return:
- the name;
- the verification status: `unset`, `verified`, `mismatch`, `missing`, or `unreachable` (DNS could not be asked);
- the time of the last check;
- the exact TXT record to publish: name `_lithium.<domain>`, value `lithium=1 key=<public key>`.

The server SHALL check the record when the name is saved, on request (`POST /api/v1/settings/server/verify`), and every 6 hours.

#### Scenario: Record not published yet
- **WHEN** the owner sets `den.example.com` before adding the TXT record
- **THEN** the status is `missing`, and the response shows the record to add

#### Scenario: Record verified
- **WHEN** `_lithium.den.example.com` carries `lithium=1 key=<this server's key>`
- **THEN** the status is `verified`

### Requirement: Resolve a public name
`GET /api/v1/resolve?name=<domain>` SHALL be public. It SHALL look up `_lithium.<domain>` and return the server key it publishes. If no Lithium record exists, it SHALL respond `404`.

#### Scenario: Friend's app resolves a name
- **WHEN** an app resolves `den.example.com`, whose record carries a key
- **THEN** it receives that key
