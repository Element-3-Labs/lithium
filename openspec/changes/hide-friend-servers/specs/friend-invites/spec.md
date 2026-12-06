# Spec Delta

## ADDED Requirements

### Requirement: Not offered in the apps for now
Until a person can watch through a linked server, the apps SHALL NOT offer server-to-server sharing:
- the invite dialog SHALL NOT show the friend link;
- there SHALL be no page to add, check or remove connections.

The server API SHALL stay as specified.

#### Scenario: Creating an invite
- **WHEN** an admin creates an invite in the app
- **THEN** the dialog shows only the web invite link, with no link for a friend's server

#### Scenario: Personal settings
- **WHEN** a person opens their settings
- **THEN** there is no "Shared with me" page
