## ADDED Requirements

### Requirement: Pictures made ahead
When an item's poster or backdrop becomes known, the server SHALL make its usual sizes in the background (posters 96–480 px, backdrops 1280 and 1920 px) without waiting for a request, and SHALL count the items still waiting per library.

#### Scenario: A movie with a poster next to it
- **WHEN** a scan finds `poster.jpg` next to a movie
- **THEN** the library counts it as generating pictures until its sizes exist, then the count drops to 0

#### Scenario: The spinner
- **WHEN** a library has pictures being generated
- **THEN** its sidebar item shows the spinner, labelled "Generating pictures"
