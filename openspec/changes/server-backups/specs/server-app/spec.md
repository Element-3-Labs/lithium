# Spec Delta

## ADDED Requirements

### Requirement: Restarts the server on request
When the server exits with code 75, the Lithium Server app SHALL start it again at once. It SHALL NOT count this as a crash, and SHALL show "Restarting" meanwhile.

#### Scenario: Restore from settings
- **WHEN** an owner applies a restore on a server run by the Lithium Server app
- **THEN** the app restarts the server, its status goes Restarting then Running, and the crash count is unchanged
