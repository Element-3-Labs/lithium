## ADDED Requirements

### Requirement: Choosable check interval
The server SHALL check the indexers' newest releases for wanted items at the interval set in the download settings, from 5 to 1440 minutes, every 15 minutes by default, and SHALL apply a changed interval within a minute.

#### Scenario: Every hour
- **WHEN** an admin chooses "Every hour" under Looking for releases and saves
- **THEN** the setting reads 60 and the next check comes an hour after the previous one

#### Scenario: Out of range
- **WHEN** the interval is set to 4 or 1441 minutes
- **THEN** the change is refused and nothing is saved
