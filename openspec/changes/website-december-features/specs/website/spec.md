# Spec Delta

## ADDED Requirements

### Requirement: December features are shown
The website SHALL present each of these features in a feature-page section or point, and in the features catalog:
- notifications on each person's channels;
- the desktop tray mini player;
- apps controlling each other;
- OMDb scores, rating icons and the sort source;
- languages and streaming permission per indexer;
- Top listened;
- the wanted check interval;
- the update progress bar;
- four token levels.

The home page SHALL highlight the Remote and notifications. The docs SHALL have a notifications page. The README SHALL list these features. Claims SHALL match what the code does.

#### Scenario: Token levels
- **WHEN** a visitor opens `/features/agents/`
- **THEN** the token diagram shows Read, Control, Manage and Full

#### Scenario: Notifications doc
- **WHEN** a visitor opens the docs
- **THEN** a Notifications page lists the channels and what each person can hear about

### Requirement: Unreleased features are marked coming soon
A feature that is built but not released SHALL carry a visible "Coming soon" mark wherever it is shown: on a feature-page section, a catalog entry or a home chip.

#### Scenario: Raycast
- **WHEN** a visitor sees Raycast on the home page, the catalog or the navigation page
- **THEN** it is marked "Coming soon"
