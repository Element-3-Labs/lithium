## ADDED Requirements

### Requirement: Several definitions sources
Admins SHALL be able to list, add, change and remove definitions sources, each a link to a folder of definitions, a link to one definition, or a folder on the server. This replaces the single source. There SHALL be no default, and none SHALL be suggested. The same link SHALL NOT be added twice.

Each source SHALL be read on its own when added or changed, once a day and on demand. Each SHALL show how many sites it gave and when it was last read, or why it couldn't be; its last good list SHALL stay.

#### Scenario: One source fails
- **WHEN** one of two sources can't be reached
- **THEN** it says why, and the other is refreshed as usual

#### Scenario: Changing a link
- **WHEN** an admin changes a source's link
- **THEN** its former sites leave the catalog, and those of the new link take their place

#### Scenario: Removing a source
- **WHEN** an admin removes a source
- **THEN** its sites leave the catalog, and the sites already added stay and keep working

#### Scenario: Upgrading with a source set
- **WHEN** a server with the former single source is updated
- **THEN** that source is the first of the list, with its sites

### Requirement: A site several sources define is offered once
The catalog SHALL list each site once, from the first source whose definition the engine can run, or from the first source when it can run none.

#### Scenario: The same site in two sources
- **WHEN** two sources define a site, and only the second's definition can be run
- **THEN** the catalog lists the site once, from the second source
