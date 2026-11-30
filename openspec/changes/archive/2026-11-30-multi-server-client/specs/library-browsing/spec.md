# Spec Delta

## ADDED Requirements

### Requirement: Search across libraries
`GET /api/v1/search?q=` SHALL return the top-level items (movies, shows, artists, other videos) whose title contains `q` (case-insensitive), from every library the user may see. Kids-profile age limits apply. Titles that start with `q` SHALL come first, then by sort title. `limit` SHALL default to 40, with at most 100. An empty query SHALL return an empty list.

#### Scenario: Two libraries
- **WHEN** "Big Buck Bunny" is in one movie library and "The Bunny Returns" in another, and the owner searches "bunny"
- **THEN** both are returned

#### Scenario: Libraries not granted
- **WHEN** a user who was given only the second library searches "bunny"
- **THEN** only "The Bunny Returns" is returned

### Requirement: Lookup by provider id
`GET /api/v1/items/lookup` with any of `tmdb`, `imdb`, `thetvdb`, `tvmaze`, `musicbrainz`, and optionally `kind`, SHALL return the items the user may see that carry any of the given ids. Apps use it to find the same title on each server. Without any id, it SHALL return an empty list.

#### Scenario: Same film elsewhere
- **WHEN** an app asks a server for `imdb=tt1254207`
- **THEN** that server's copies of the film are returned, with the user's progress on each
