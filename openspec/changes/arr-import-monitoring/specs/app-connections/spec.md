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

### Requirement: Choosing each imported title's library
The import list SHALL suggest, for each title that would join Wanted, the library (not a streaming one) whose titles most often share its genres and studio or network, weighed by the libraries' sizes. The dialog SHALL start each such title in its suggested library, and SHALL offer to show only missing titles and to select all or none. When the server has AI models, an admin SHALL be able to ask one to choose each wanted title's library from the libraries' names, common genres and example titles; choices naming a library or title not offered SHALL be ignored, and nothing SHALL be imported until the admin imports.

#### Scenario: A documentary
- **WHEN** a wanted movie's genres are Documentary and one movies library holds the documentaries
- **THEN** its row suggests that library

#### Scenario: An AI model places the titles
- **WHEN** the admin asks an AI model
- **THEN** each wanted title it placed moves to the library it chose, and the others keep theirs
