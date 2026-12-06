## ADDED Requirements

### Requirement: Scores for titles that aren't here
`GET /api/v1/scores?imdb=<id>` SHALL return the OMDb scores (IMDb, Rotten Tomatoes, Metacritic) of any IMDb id to signed-in users, cached on the server for 30 days. It SHALL answer `400` for an id that isn't an IMDb id, and an empty list when no OMDb key is set or OMDb is paused. A title's page for a movie or show no server has SHALL add these scores to its own, without repeating a source. Discover tiles SHALL NOT ask, so browsing doesn't spend OMDb's daily limit.

#### Scenario: A movie from Discover
- **WHEN** a person opens a movie from Discover that no server has, and the server has an OMDb key
- **THEN** its page shows its Rotten Tomatoes score next to its TMDB score

#### Scenario: Asked twice
- **WHEN** two people open the same title within 30 days
- **THEN** OMDb is asked once
