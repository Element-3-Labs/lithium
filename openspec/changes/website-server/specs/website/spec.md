# Spec Delta

## ADDED Requirements

### Requirement: The server has its own feature page
The website SHALL have a `/features/server/` page presenting:
- the standalone install;
- the overview stats;
- live health;
- jobs;
- control of every setting from the app;
- that there is no account and no cloud.

The homepage SHALL link to it from a big section.

#### Scenario: From the catalog
- **WHEN** a visitor opens `/features/` and picks "Server overview"
- **THEN** the server feature page opens

### Requirement: The docs sidebar scrolls
On wide screens, the docs sidebar SHALL scroll with the mouse wheel when it is taller than the window, without scrolling the page.

#### Scenario: Wheel over the sidebar
- **WHEN** a visitor turns the wheel over the docs sidebar
- **THEN** the sidebar scrolls and the page stays where it is
