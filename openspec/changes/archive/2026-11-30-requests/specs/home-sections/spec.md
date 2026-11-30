## ADDED Requirements

### Requirement: Now available
`GET /api/v1/home` SHALL include `available`: the caller's accepted requests whose title is now in a library they can see, newest first, until they dismiss them (`POST /api/v1/requests/{id}/seen`). Home SHALL show them first as "Now available", merged across servers. The row SHALL be on by default and can be turned off in Home settings. Opening such a title or choosing "Dismiss" SHALL dismiss it.

#### Scenario: Arrived
- **WHEN** a movie someone requested is imported into a library they can see
- **THEN** their Home shows it under "Now available" until they open it or dismiss the row
