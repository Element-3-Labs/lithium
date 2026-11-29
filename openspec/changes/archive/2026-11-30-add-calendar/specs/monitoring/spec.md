## ADDED Requirements

### Requirement: Movie release dates
Wanted movies SHALL carry their cinema, digital and physical release dates from TMDB, for the metadata language's region or else the earliest anywhere, refreshed at least daily.

#### Scenario: Digital date announced
- **WHEN** TMDB adds a digital release date for a wanted movie
- **THEN** the wanted movie shows it after the next refresh
