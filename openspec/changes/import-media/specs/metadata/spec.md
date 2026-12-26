## ADDED Requirements

### Requirement: Titles an NFO locks
A title whose NFO has `<lockdata>true</lockdata>` and no provider id SHALL NOT be searched for with a provider, SHALL keep the NFO's info through "Replace all info", and SHALL NOT be listed in Matches. When an admin edits a title whose NFO Lithium wrote for an import by hand, the NFO SHALL follow.

#### Scenario: Another film has the same name
- **WHEN** a documentary described by hand has the title and year of a film on TMDB
- **THEN** it stays the documentary, also in a new server that reads the same folder

#### Scenario: Edited later
- **WHEN** an admin changes its title in the app
- **THEN** its NFO has the new title
