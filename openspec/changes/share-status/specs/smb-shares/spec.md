## ADDED Requirements

### Requirement: Share status
The server SHALL keep, in memory since it started, each network share's status: `online` when its last outcome was an answer, `offline` when its last outcome was a failure to reach it (with why and when), `unknown` when it wasn't used yet, and `checking` while a check runs. Every share operation SHALL update it (an answer such as "no such file" counts as reachable); `POST /api/v1/network-shares/{id}/check` (admins) SHALL sign in, list the share's root within the test deadline, record the outcome and return the share. Shares SHALL be checked once in the background at start without delaying it, and a share just added SHALL count as answered. `GET /api/v1/network-shares` SHALL include each share's `status`, and a change of state SHALL publish `share.status` with the share's id. The Network shares page SHALL show each share's status in words with a dot (never colour alone), the libraries using it, and a Check now button, and SHALL follow the event.

#### Scenario: A share that answers
- **WHEN** an admin checks a share whose server answers
- **THEN** its status is `online` with when it was checked

#### Scenario: A share nobody answers for
- **WHEN** an admin checks a share whose server doesn't answer
- **THEN** its status is `offline` with why it can't be reached

#### Scenario: Not for others
- **WHEN** someone not signed in asks to check a share
- **THEN** the server responds `401`
