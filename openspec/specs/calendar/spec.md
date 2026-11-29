# calendar Specification

## Purpose
TBD - created by archiving change add-calendar. Update Purpose after archive.

## Requirements

### Requirement: My calendar
Admins SHALL list, for a date range of up to 62 days:
- the air dates of wanted episodes;
- the cinema, digital and physical release dates of wanted movies.

Each entry SHALL have a status: `upcoming` for future dates; otherwise `available`, `downloading` or `missing`.

#### Scenario: Next week's episode
- **WHEN** a wanted show has an episode airing in three days
- **THEN** the calendar lists it on that day as upcoming

#### Scenario: Missing aired episode
- **WHEN** an episode aired yesterday and isn't in the library or downloading
- **THEN** it's listed yesterday as missing

### Requirement: Discover calendar
Admins SHALL browse upcoming movie releases (TMDB) and airing episodes (TVmaze) for up to 14 days, filtered by type, genre and network. Each entry SHALL carry what's needed to add it to the wanted list, and say when it's already wanted.

#### Scenario: Add from discover
- **WHEN** an admin adds a show premiering this week from the discover calendar
- **THEN** it's on the wanted list, and the calendar marks it as wanted

### Requirement: Range limits
Ranges longer than allowed, or with the end before the start, SHALL respond `400`.

#### Scenario: Too long
- **WHEN** an admin asks discover for 30 days
- **THEN** the server responds `400`
