# calendar Specification

## Purpose
TBD - created by archiving change add-calendar. Update Purpose after archive.

## Requirements

### Requirement: My calendar
Admins SHALL list, for a date range of up to 62 days:
- the air dates of wanted episodes;
- the cinema, digital and physical release dates of wanted movies;
- the release dates of wanted albums (MusicBrainz first release date, kept on the wanted entry and refreshed daily while the album isn't out).

Each entry SHALL have a status: `upcoming` for future dates; otherwise `available`, `downloading` or `missing`. Album entries SHALL carry their artist.

#### Scenario: Next week's episode
- **WHEN** a wanted show has an episode airing in three days
- **THEN** the calendar lists it on that day as upcoming

#### Scenario: Missing aired episode
- **WHEN** an episode aired yesterday and isn't in the library or downloading
- **THEN** it's listed yesterday as missing

#### Scenario: Wanted album
- **WHEN** a wanted album comes out in five days
- **THEN** the calendar lists it on that day as upcoming, with its artist

### Requirement: Discover calendar
Admins SHALL browse upcoming movie releases (TMDB), airing episodes (TVmaze) and album and EP releases (ListenBrainz) for up to 14 days, filtered by type, genre and network. Each entry SHALL carry what's needed to add it to the wanted list, and say when it's already wanted.

#### Scenario: Add from discover
- **WHEN** an admin adds a show premiering this week from the discover calendar
- **THEN** it's on the wanted list, and the calendar marks it as wanted

#### Scenario: Album already wanted
- **WHEN** an album coming out this week is already on the wanted list
- **THEN** the discover calendar's album entry says it's wanted

### Requirement: Range limits
Ranges longer than allowed, or with the end before the start, SHALL respond `400`.

#### Scenario: Too long
- **WHEN** an admin asks discover for 30 days
- **THEN** the server responds `400`

### Requirement: Music in the calendar for everyone
The calendar for everyone SHALL list upcoming albums and EPs (ListenBrainz fresh releases) on their release day, with a **Music** kind next to Shows and Movies, and with All including them. With "Only my libraries", an album SHALL be listed when one of its artists is in the person's music libraries (by MusicBrainz artist id); otherwise the week's releases are listed. An album entry SHALL show its cover, title and artist, and open the album: the library's copy when it's here, else its details to request it. Home's "Coming this week" SHALL include albums by the person's artists.

#### Scenario: A new album by an artist I have
- **WHEN** an artist in the person's music library has an album coming out on Friday
- **THEN** the calendar lists it on Friday with "Only my libraries" on

#### Scenario: Music only
- **WHEN** the person picks Music
- **THEN** only albums and EPs are listed

### Requirement: Coming this week on Home
Home's "Coming this week" row SHALL list the next 7 days of releases with an "Only my libraries" toggle in its header, on by default and remembered on the device. On, the row SHALL list titles from the person's libraries (and albums by their artists); off, everything coming out, most popular first. A profile with an age limit SHALL keep its libraries and not see the toggle. The row SHALL show whenever the week has releases. Each tile SHALL mark the day it comes out on its artwork: "Today", "Tomorrow", else the short weekday.

#### Scenario: Everything coming out
- **WHEN** the person switches "Only my libraries" off in the row
- **THEN** the row lists the week's releases, including titles no server has, and stays so after a reload

#### Scenario: The day on each tile
- **WHEN** an episode airs tomorrow
- **THEN** its tile in the row is marked "Tomorrow"
