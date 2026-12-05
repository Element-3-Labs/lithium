## ADDED Requirements

### Requirement: Finished entries leave the wanted list
A wanted entry SHALL be removed once nothing is left to get, after an import and at the daily refresh:
- a movie or album, when its library file is `available` (at or above the cutoff, or of unknown quality);
- a show, when TVmaze reports it ended and every monitored episode is `available`.

Removing it SHALL keep its files and downloads, as removing an entry by hand does.

#### Scenario: Movie imported at the cutoff
- **WHEN** a wanted movie's 1080p download is imported and the profile's cutoff is 1080p
- **THEN** the movie leaves the wanted list and its file stays in the library

#### Scenario: Movie below the cutoff
- **WHEN** a wanted movie is imported in 720p and the cutoff is 1080p
- **THEN** it stays as "Looking for better quality" and leaves once a 1080p upgrade is imported

#### Scenario: Running show
- **WHEN** every monitored episode of a running show is imported
- **THEN** the show stays on the wanted list for its next episodes

#### Scenario: Ended show complete
- **WHEN** a show has ended and its last missing monitored episode is imported
- **THEN** the show leaves the wanted list
