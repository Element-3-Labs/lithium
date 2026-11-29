# library-browsing Specification

## Purpose
Lets clients browse what a library contains: top-level items with search and paging, an item's details and files, and its children (seasons, episodes, albums, tracks).

## Requirements

### Requirement: Library contents
`GET /api/v1/libraries/{id}/items` SHALL return the library's top-level items (movies, shows, artists or videos) sorted by title, ignoring a leading "The", "A" or "An" and letter case. It SHALL accept `q` (case-insensitive title search), `limit` (default 100, at most 500) and `offset`, and SHALL return the page with the total count.

#### Scenario: Search
- **WHEN** a client lists items with `q=matrix`
- **THEN** only items whose title contains "matrix" in any letter case are returned, with the matching total

#### Scenario: Sort ignores articles
- **WHEN** a library has "The Matrix", "Alien" and "Zodiac"
- **THEN** the order is "Alien", "The Matrix", "Zodiac"

### Requirement: Item details
`GET /api/v1/items/{id}` SHALL return the item's id, library id, parent id, kind, title, year, index number (season, episode or track number), date added, number of children and its files (id, file name, size). It SHALL also return the item's metadata: overview, genres, air date, external ids, metadata status, and the URLs of its poster and backdrop images when they exist. Item lists SHALL include the same metadata fields except files. `GET /api/v1/items/{id}/children` SHALL return its direct children ordered by index number, then title. Items in libraries the user cannot see SHALL respond `404`.

#### Scenario: Show with seasons
- **WHEN** a client requests the children of a show
- **THEN** it receives the show's seasons ordered by season number

#### Scenario: Server paths stay private
- **WHEN** a user reads a movie item
- **THEN** each file shows its file name and size but not its full path on the server

#### Scenario: Matched movie
- **WHEN** a client reads a matched movie
- **THEN** the response includes its overview, genres, external ids, `metadata_status` `matched` and a poster URL

### Requirement: Item details in responses
Item responses SHALL include `runtime`, `tagline`, `studios` and `scores` (empty when unknown). Item details SHALL also include `credits`.

#### Scenario: Show page data
- **WHEN** a client gets a matched show
- **THEN** the response has its TVmaze score, network and cast
