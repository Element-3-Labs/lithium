## ADDED Requirements

### Requirement: File length in item responses
Item responses SHALL include `length`: the length in seconds of the item's newest file, as probed, or `null` when it has no file or the file isn't probed yet.

#### Scenario: Track list
- **WHEN** a client lists an album's children
- **THEN** each track carries its file's length, without a request per track
