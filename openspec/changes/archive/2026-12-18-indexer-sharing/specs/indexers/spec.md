## MODIFIED Requirements

### Requirement: Indexer seeding rules
An indexer MAY set its own sharing rules for the downloads grabbed from it; without them those downloads follow the Downloads settings. Its rules SHALL be a share ratio and a seeding time, where 0 means no limit, and whether both are needed or either is enough. An empty ratio or time uses the global setting. With both needed, a download SHALL keep seeding until every non-zero limit is met; with either, until one is. With no limit at all, it seeds on.

An indexer MAY say whether its finished downloads leave the list once imported and done sharing; empty uses the Downloads settings.

An indexer MAY cap the upload speed of its downloads in KB/s, on top of the global limits; empty or 0 is no cap. The cap SHALL hold after a server restart and SHALL apply to its running downloads when it changes.

The indexer dialog SHALL offer the Downloads settings' sharing choices (Until shared once, For a day, Always, Custom) and "Same as Downloads settings".

#### Scenario: Ratio met, time not
- **WHEN** a download from an indexer requiring ratio 1.0 and 72 hours, both needed, has reached ratio 2.0 after 1 hour
- **THEN** it keeps seeding

#### Scenario: Either is enough
- **WHEN** a download from an indexer set to ratio 1.0 or 24 hours, either enough, has reached ratio 1.0 after 1 hour
- **THEN** it stops seeding

#### Scenario: Leaves the list for one tracker only
- **WHEN** the Downloads settings keep finished downloads, an indexer says they leave the list, and a download from it is imported and done sharing
- **THEN** it leaves the list, its files stay, and a finished download added by hand stays listed

#### Scenario: Upload cap across a restart
- **WHEN** an indexer caps uploads at 100 KB/s and the server restarts while one of its downloads seeds
- **THEN** that download is added again with the 100 KB/s cap
