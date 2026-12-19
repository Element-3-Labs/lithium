## ADDED Requirements

### Requirement: Scores on a wanted title
A wanted movie or show's page SHALL show its scores under its title, as a Discover title page does: TMDB's, then IMDb, Rotten Tomatoes and Metacritic from the server's OMDb key (`GET /api/v1/scores`, by the title's IMDb id). Without an OMDb key it SHALL show TMDB's alone, with no prompt; with no score at all it SHALL show nothing. Wanted albums SHALL show no scores.

#### Scenario: A wanted movie with every source
- **WHEN** an admin opens a wanted movie that TMDB and OMDb both score
- **THEN** its page shows TMDB, IMDb, Rotten Tomatoes and Metacritic chips under the title

#### Scenario: No OMDb key
- **WHEN** the server has no OMDb key
- **THEN** the wanted movie shows its TMDB score alone
