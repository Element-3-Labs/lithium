## MODIFIED Requirements

### Requirement: Search across libraries
`GET /api/v1/search?q=` SHALL return the top-level items (movies, shows, artists, other videos) whose title contains `q` (case-insensitive), from every library the user may see. Kids-profile age limits apply. Titles that start with `q` SHALL come first, then by sort title. `limit` SHALL default to 40, with at most 100, and `offset` (default 0) SHALL skip that many results for the next page. An empty query SHALL return an empty list.

With `kind` (an item kind such as `movie`, `album` or `track`), it SHALL return only items of that kind, at any level: albums and tracks are then found by their own titles. With `year_from` and/or `year_to`, it SHALL return only items whose year is within the bounds (inclusive); items without a year SHALL be left out. `year_from` greater than `year_to` SHALL be refused with 400.

#### Scenario: Two libraries
- **WHEN** "Big Buck Bunny" is in one movie library and "The Bunny Returns" in another, and the owner searches "bunny"
- **THEN** both are returned

#### Scenario: Libraries not granted
- **WHEN** a user who was given only the second library searches "bunny"
- **THEN** only "The Bunny Returns" is returned

#### Scenario: The next page
- **WHEN** the owner searches "bunny" with `limit=2`, then with `limit=2&offset=2`
- **THEN** the second page continues the first, without repeating a title

#### Scenario: Songs by kind
- **WHEN** the owner searches "digital" with `kind=track`, and an album has the track "Digital Love"
- **THEN** the track is returned, with its album as parent; without `kind`, it is not

#### Scenario: A decade
- **WHEN** the owner searches "bunny" with `year_from=2000&year_to=2009`
- **THEN** only titles from 2000 to 2009 are returned

#### Scenario: Bounds the wrong way round
- **WHEN** the owner searches with `year_from=2010&year_to=2000`
- **THEN** the server answers 400
