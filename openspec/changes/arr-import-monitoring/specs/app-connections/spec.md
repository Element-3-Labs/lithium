## ADDED Requirements

### Requirement: Importing from an *arr app once
Radarr, Sonarr and Lidarr connections SHALL NOT sync on their own. An admin SHALL be able to list an app's monitored movies, shows or artists with what importing each would do: turn monitoring on for the matching title of a library, nothing (already monitored), add it to Wanted (no files in the app and not in a library), or nothing (files in the app but not in a library). Importing the chosen rows SHALL monitor existing titles in their own library and add wanted ones to the library chosen for each row, which SHALL be a library of that kind; quality profiles SHALL be mapped by name; and searching them right away SHALL be optional. The connection SHALL stay saved to import again later.

#### Scenario: The list
- **WHEN** an admin lists a Radarr import with a movie in a library, a monitored one, one without files, and one with files but in no library
- **THEN** the rows read monitor, monitored, want and elsewhere

#### Scenario: Importing
- **WHEN** the admin imports a `monitor` row and a `want` row with a library chosen
- **THEN** the first title becomes monitored and the second is wanted in the chosen library

#### Scenario: A library of the wrong kind
- **WHEN** a `want` show is imported into a movie library
- **THEN** the import refuses it

#### Scenario: No sync
- **WHEN** an hour passes with an *arr connection saved
- **THEN** nothing is added to Wanted by it
