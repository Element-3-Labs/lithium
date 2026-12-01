## MODIFIED Requirements

### Requirement: Search across libraries
`GET /api/v1/search?q=` SHALL return the top-level items (movies, shows, artists, other videos) whose title contains `q` (case-insensitive), from every library the user may see. Kids-profile age limits apply. Titles that start with `q` SHALL come first, then by sort title. `limit` SHALL default to 40, with at most 100, and `offset` (default 0) SHALL skip that many results for the next page. An empty query SHALL return an empty list.

#### Scenario: Two libraries
- **WHEN** "Big Buck Bunny" is in one movie library and "The Bunny Returns" in another, and the owner searches "bunny"
- **THEN** both are returned

#### Scenario: Libraries not granted
- **WHEN** a user who was given only the second library searches "bunny"
- **THEN** only "The Bunny Returns" is returned

#### Scenario: The next page
- **WHEN** the owner searches "bunny" with `limit=2`, then with `limit=2&offset=2`
- **THEN** the second page continues the first, without repeating a title
