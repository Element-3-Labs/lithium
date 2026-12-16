## MODIFIED Requirements

### Requirement: Episode monitoring
A wanted show SHALL monitor all episodes, future episodes only, only the episodes checked (`some`), or none, and each episode SHALL be toggleable. Episode lists SHALL be refreshed at least daily, and new episodes SHALL be monitored unless monitoring is `none` or `some`. Checking an episode of a show set to `none` SHALL set the show to `some`, so that the episode is searched for.

#### Scenario: Future only
- **WHEN** a show is added with "future episodes"
- **THEN** its existing episodes are not monitored, and an episode announced later is

#### Scenario: One episode of a show set to none
- **WHEN** an admin checks one episode of a show whose monitoring is `none`
- **THEN** the show reads "Only those checked", that episode is searched for, and no other is
