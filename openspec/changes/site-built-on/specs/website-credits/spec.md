## ADDED Requirements

### Requirement: Projects Lithium is built on
The website SHALL credit the open-source projects Lithium is built on, from one list giving each one's name, link, license and role. The Credits page SHALL list all of them; the home page SHALL show the main ones; feature, media and documentation pages SHALL name the projects behind what they describe.

#### Scenario: Credits page
- **WHEN** someone opens the Credits page
- **THEN** it lists every project with a link to it, its license and what it does in Lithium

#### Scenario: Feature page
- **WHEN** someone opens the Downloads feature page
- **THEN** a "Built on" panel names librqbit, linking to it and to the full list

#### Scenario: Unknown project
- **WHEN** a page names a project that isn't in the list
- **THEN** the site build fails
