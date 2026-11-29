# Spec Delta

## MODIFIED Requirements

### Requirement: Scan events
The server SHALL publish `library.scan` events with the library id and state `started`; then, while the scan runs, state `progress` with the number of media files `found` and the number `processed` so far, at least once after the folders are walked and after each import batch; then `finished` (with added, updated, removed and unrecognized counts) or `failed` (with an error message).

#### Scenario: Scan completes
- **WHEN** a scan of a library finishes
- **THEN** connected clients receive a `library.scan` event with state `finished` and the counts

#### Scenario: Large first scan
- **WHEN** a first scan imports 1,201 files
- **THEN** clients receive `progress` events whose `processed` count rises to 1,201 before `finished`
