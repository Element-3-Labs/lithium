## MODIFIED Requirements

### Requirement: Download control
Admins SHALL pause, resume and remove downloads. Removing SHALL keep the files unless `delete_files` is set. A download SHALL stop seeding once it reaches the configured share ratio or seeding time; a limit of 0 means no limit. A download grabbed from an indexer with its own seeding rules SHALL instead follow those rules: both limits must be met.

Torrents marked private SHALL use only their trackers: no DHT and no peer exchange.

#### Scenario: Remove keeping files
- **WHEN** an admin removes a finished download without `delete_files`
- **THEN** it leaves the list, and its files stay on disk

#### Scenario: Private tracker minimum
- **WHEN** a download comes from an indexer requiring 72 hours of seeding
- **THEN** it keeps seeding for 72 hours, even if the global ratio is reached first
