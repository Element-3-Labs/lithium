## ADDED Requirements

### Requirement: Projects credited in full
The Credits page SHALL list every notable open-source project the server and apps depend on, each with its license as its package declares it, and feature, media and device pages SHALL list the projects behind what they describe.

#### Scenario: A feature page
- **WHEN** a visitor reads the server feature page
- **THEN** its open source block lists the server's runtime, web, database, file watching, cryptography and backup projects

#### Scenario: A long list on a wide page
- **WHEN** the list is taller than the heading beside it at 1440 px
- **THEN** the heading stays in view while the list scrolls
