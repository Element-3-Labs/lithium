## ADDED Requirements

### Requirement: A link goes both ways
Linking two servers with one code SHALL let each admin pick the libraries the other server sees, its streams at once and the quality of each, and change them at any time. The server that pastes the code SHALL share nothing its admin didn't pick. Only a server's own files SHALL be shared.

#### Scenario: Sharing in return
- **WHEN** Nicolas pastes Olivier's code and ticks his Movies
- **THEN** each server lists the other, and Olivier can show Nicolas's Movies in his libraries

#### Scenario: Nothing ticked
- **WHEN** Nicolas pastes the code and ticks nothing
- **THEN** he sees Olivier's libraries, and Olivier sees none of his until he picks some

#### Scenario: A link from before
- **WHEN** both servers of a one-way link run a version with two-way links
- **THEN** the link goes both ways with no new code, and nothing new is shared

#### Scenario: An older server
- **WHEN** the other server doesn't know two-way links
- **THEN** what was shared keeps working, and the page says that server needs to update

### Requirement: Unlinking ends both ways
Removing a link from either server SHALL remove each one's titles from the other, and each one's access.

#### Scenario: Olivier unlinks
- **WHEN** Olivier unlinks Nicolas's server
- **THEN** neither shows the other's titles, and Nicolas's page says the link was removed

### Requirement: A shared library with no place is told
While a linked server shares libraries that show nowhere, Home SHALL say so to owners and admins, with a link to the page that places them, until they have a place or the person dismisses it.

#### Scenario: A new library is shared
- **WHEN** Nicolas shares two libraries with Olivier's server
- **THEN** Olivier's Home says they don't show yet, and the line opens Linked servers

### Requirement: Linked servers don't copy each other's info without end
A title with files on a server SHALL take info only from a linked server that matched it itself, and a server SHALL NOT ask a linked server for an image on behalf of another linked server.

#### Scenario: The same film on both, no TMDB key
- **WHEN** both servers have the film, and neither can match it
- **THEN** repeated copies change nothing on either
