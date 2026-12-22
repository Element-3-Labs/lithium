## ADDED Requirements

### Requirement: Shows TVmaze doesn't list yet
When TVmaze's lookup finds no show for a title's TheTVDB or IMDb id, its page SHALL be built from TMDB (found by that id): its details and its seasons with their episodes. Such a show SHALL NOT offer "Request to add", since requests and follows use the TVmaze id, and the page SHALL say it can be requested once TVmaze lists it.

#### Scenario: A new show
- **WHEN** a person opens `/title/thetvdb-484572`, a show TMDB has and TVmaze doesn't
- **THEN** its page shows its title and episodes, no "Request to add", and "It can be requested once TVmaze lists it."

#### Scenario: Unknown everywhere
- **WHEN** neither TVmaze nor TMDB knows the id
- **THEN** the page says the title can't be found, as before
