## ADDED Requirements

### Requirement: Details and scores
Matched movies and shows SHALL get, when providers have them:
- runtime, tagline, and studios or networks;
- scores: TMDB (with the TMDB key) and TVmaze (shows, no key), plus IMDb, Rotten Tomatoes and Metacritic with an optional OMDb key.

Each score SHALL carry its source, value, scale and, when known, the number of votes. Items matched before this change SHALL get details in the background.

#### Scenario: Movie details
- **WHEN** a movie is matched on TMDB and an OMDb key is set
- **THEN** it has a TMDB score, an IMDb score, a runtime and a cast

### Requirement: Optional TVDB and OMDb providers
Admins SHALL be able to set a TVDB API key and PIN, and an OMDb API key, in the metadata settings. They are write-only, like the TMDB key.

TVDB SHALL add cast and content ratings for shows with a TVDB id. OMDb SHALL add IMDb, Rotten Tomatoes and Metacritic scores for items with an IMDb id. When OMDb refuses the key or the daily limit is reached, OMDb lookups SHALL pause for 24 hours without failing other metadata.

#### Scenario: OMDb limit reached
- **WHEN** OMDb answers 401 during a run
- **THEN** the remaining items still get TMDB and TVmaze details, and OMDb is not called again for 24 hours

### Requirement: Refresh metadata
Admins SHALL be able to refresh metadata with `POST` on `/api/v1/items/{id}/metadata/refresh`, `/api/v1/libraries/{id}/metadata/refresh` or `/api/v1/metadata/refresh`, with `mode` set to:
- `missing` (default): unmatched items are searched again; only absent details are fetched.
- `replace`: all details and artwork are fetched again.

Both modes SHALL keep existing matches: matched items are fetched by their provider id, never searched by title. The response SHALL be `202` with the number of items queued. Library responses SHALL report `metadata_refreshing`, the items still queued. Users SHALL get `403`.

#### Scenario: Refresh keeps a hand-made match
- **WHEN** an admin fixed a movie's match by hand and then replaces all info of its library
- **THEN** the movie keeps that match, with fresh details

#### Scenario: Fill in missing info is quick
- **WHEN** an admin fills in missing info for a library whose items all have details
- **THEN** nothing is queued and no provider is called
