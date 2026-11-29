# Spec Delta

## MODIFIED Requirements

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
