## ADDED Requirements

### Requirement: Download destination
A download MAY have a destination: a library and a title (a TMDB movie or a TVmaze show, with a season and episodes for shows).
- When the download is added with a destination, Lithium SHALL link it to that title's Wanted entry. When there is none, it SHALL create one that is not monitored.
- The download SHALL be imported into its own library, which MAY differ from the Wanted entry's.
- A movie SHALL need a movies library, and a show a shows library.

`PUT /api/v1/downloads/{id}/destination` SHALL set, change or clear the destination until the download is imported (`409` afterwards). A finished download SHALL be imported once it gets a destination.

#### Scenario: Grab into a chosen library
- **WHEN** an admin grabs a release into the "Kids TV" library as Firefly, season 1, episode 2
- **THEN** a not-monitored Firefly entry is created, and when the download finishes, the episode is imported into "Kids TV" with that library's naming

#### Scenario: Destination set later
- **WHEN** a magnet added without a destination has finished, and the admin then chooses a library and title
- **THEN** the files are imported into that library

#### Scenario: Wrong library kind
- **WHEN** a movie is sent to a shows library
- **THEN** the server responds `400`, and nothing is added

### Requirement: Identify a release
`GET /api/v1/releases/identify?name=` SHALL parse a release name into a title, year, season and episodes. It SHALL return matching movies (TMDB) or shows (TVmaze), the best match first.

#### Scenario: Episode release
- **WHEN** the name is `Firefly.S01E02.Bushwhacked.720p.WEB-DL`
- **THEN** the kind is show, season 1, episode 2, and the first match is Firefly
