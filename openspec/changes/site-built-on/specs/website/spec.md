## ADDED Requirements

### Requirement: Built on open source block
The block listing the open-source projects behind a page SHALL be drawn without a card: the open source mark in the accent colour, the heading, a link to every project, and one hairline row per project with its name and what it does. It SHALL lay out by the width of its container, not the viewport.

#### Scenario: A wide page
- **WHEN** the block sits in a full-width section at 1440 px
- **THEN** the heading sits on the left and the project rows on the right

#### Scenario: A narrow column
- **WHEN** the block sits in the docs column or on a 390 px phone
- **THEN** the project rows sit under the heading, without horizontal overflow
