## ADDED Requirements

### Requirement: Media info on the Apple TV
The Apple TV's item menu SHALL offer Media info, showing the same sections and rows as the web app (`mediaInfoSections` from `@lithium/core`), scrollable with the remote.

#### Scenario: A movie on the Apple TV
- **WHEN** the person holds Select on a movie and chooses Media info
- **THEN** the movie's details and its file's streams show, and Menu closes them
