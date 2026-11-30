## ADDED Requirements

### Requirement: Indexer credentials
An indexer MAY have, besides its API key:
- a username and password, sent as HTTP Basic auth;
- a cookie header.

They SHALL be write-only: responses report only whether each is set. They SHALL be sent with every request to the indexer. When a `.torrent` link from that indexer is fetched, they SHALL be sent only if the link is on the indexer's host.

#### Scenario: Basic auth
- **WHEN** an indexer behind Basic auth is saved with its username and password, then tested
- **THEN** the test succeeds, and the response holds `password_set: true` but not the password

#### Scenario: Cookie stays on its host
- **WHEN** a grabbed release links to a `.torrent` on another host
- **THEN** the request carries neither the indexer's cookie nor its Basic auth

### Requirement: Challenge solver
Admins MAY set a challenge-solver URL (FlareSolverr-compatible). When an indexer answers with an anti-bot challenge:
- Lithium SHALL ask the solver;
- it SHALL reuse the resulting cookies and user agent for that host for 30 minutes;
- it SHALL retry the request once.

Without a solver, the error SHALL say the site needs one.

#### Scenario: Challenge passed
- **WHEN** an indexer answers a search with a challenge and a solver is set
- **THEN** the solver is called once, the retried search succeeds, and the next search goes straight through with the cached clearance

#### Scenario: No solver
- **WHEN** an indexer answers with a challenge and no solver is set
- **THEN** the indexer's error says it needs a challenge solver

### Requirement: Indexer seeding rules
An indexer MAY set a minimum share ratio and seeding time. A download grabbed from it SHALL keep seeding until both limits are met; an empty value uses the global setting, and 0 means no requirement.

#### Scenario: Ratio met, time not
- **WHEN** a download from an indexer requiring ratio 1.0 and 72 hours has reached ratio 2.0 after 1 hour
- **THEN** it keeps seeding
