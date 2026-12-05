# Spec Delta

## ADDED Requirements

### Requirement: Features shipped since the refresh are shown
The website SHALL present each of these features in a feature-page section with a heading, a body, points and a visual (a drawn diagram or a real screenshot):
- AI agents over MCP and scoped API tokens;
- the import from Plex and the *arrs, with suggested libraries and the Monitored switch;
- Grab results;
- file destinations for downloads;
- the documentation adapted to the reader's server;
- casting;
- streaming libraries;
- network shares;
- the server overview and jobs.

Each feature SHALL also be listed in the features catalog. Claims SHALL match what the code does; nothing planned SHALL be shown as shipped.

#### Scenario: Agents page
- **WHEN** a visitor opens `/features/agents/`
- **THEN** it shows how an agent drives an open app, what each token scope allows, the API and the docs for your server

#### Scenario: From the catalog
- **WHEN** a visitor opens `/features/` and picks "Cast to any screen"
- **THEN** the streaming feature page opens

### Requirement: Screenshots show only credited works and no machine data
Screenshots on the website SHALL show only works credited on the credits page. They SHALL NOT show personal data or details of the machine that captured them, such as its paths, CPU, memory or disks.

#### Scenario: Server overview capture
- **WHEN** the overview screenshot is taken
- **THEN** it shows the collection and server totals and the recently added titles, without the machine gauges or disk paths
