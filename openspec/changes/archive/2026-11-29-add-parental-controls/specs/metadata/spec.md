## ADDED Requirements

### Requirement: Ratings from providers
With a TMDB key, the metadata agent SHALL fetch a content rating:
- for movies, from TMDB release dates;
- for shows, from TMDB TV content ratings, found through the show's TVDB or IMDb id.

It SHALL prefer the metadata language's region, then US, then any region whose rating maps to an age. Items matched before this change SHALL get ratings in the background without a full refresh.

#### Scenario: Movie certification
- **WHEN** a movie is matched on TMDB and its US release is rated `PG-13`
- **THEN** the item has content rating `PG-13` and minimum age 13
