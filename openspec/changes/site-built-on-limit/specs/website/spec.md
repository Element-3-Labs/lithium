## ADDED Requirements

### Requirement: Short project lists outside the docs
Feature, media and device pages SHALL show at most five projects in their open source block, the most important first, with the link to every project; docs pages SHALL show their whole list.

#### Scenario: A long list on a feature page
- **WHEN** a feature page credits more than five projects
- **THEN** its block shows the first five and links to the full list

#### Scenario: A docs page
- **WHEN** a docs page credits more than five projects
- **THEN** its block shows all of them
