## ADDED Requirements

### Requirement: Search budget
Each indexer SHALL have a search budget for searches the server makes on its own (availability checks of streaming libraries): at most `searches_per_hour` searches per rolling hour, 60 by default, settable from 1 to 1000 under Advanced on the indexer (`PATCH /api/v1/indexers/{id}`). Searches a person starts (release search, a monitored title's manual search, resolving a release to play) SHALL NOT be limited by it, but SHALL count toward it.

After a failed search the indexer SHALL rest before its next background search: 1 minute, doubling after each further failure up to 6 hours, and reset by a success. A challenge the solver can't pass, or an HTTP `429`, SHALL rest it for 1 hour (or the `Retry-After` it gives, when longer). An indexer that is resting or over budget SHALL be skipped by background searches, which go on with the others; the indexer list SHALL show when it will search again.

#### Scenario: Budget spent
- **WHEN** an indexer with a budget of 2 has served 2 background searches in the last hour and a third title is due
- **THEN** the third is searched only on the other enabled indexers, and the first indexer is searched again once an hour has passed since its first search

#### Scenario: Rate limited
- **WHEN** an indexer answers a background search with `429` and `Retry-After: 7200`
- **THEN** no background search reaches it for 2 hours, and the indexer list says when it resumes

#### Scenario: A person's search
- **WHEN** an admin runs a release search while an indexer's budget is spent
- **THEN** that indexer is searched anyway
