## MODIFIED Requirements

### Requirement: Overview page
The web UI SHALL open a server's administration on an Overview page showing these statistics, with the totals first, then Recently added and Needs attention, then activity, libraries and disks, quality, most watched and insights. Every panel SHALL be readable without charts (values written as text) and usable with a D-pad.

#### Scenario: Open a server
- **WHEN** an administrator selects a server in the sidebar
- **THEN** the Overview page shows its totals, quality, activity and insights

#### Scenario: Something to fix
- **WHEN** a film is unmatched
- **THEN** Needs attention lists it near the top of the Overview, linked to its page
