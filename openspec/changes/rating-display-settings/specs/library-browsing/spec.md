## MODIFIED Requirements

### Requirement: Library contents
`GET /api/v1/libraries/{id}/items` SHALL return the library's top-level items (movies, shows, artists or videos). It SHALL accept:
- `q`: case-insensitive title search;
- `limit` (default 100, at most 500) and `offset`;
- `sort`, which sets the order:
  - `title` (the default), ignoring a leading "The", "A" or "An" and letter case;
  - `added`, a show by its newest episode;
  - `year`;
  - `rating`, the best score as a share of its scale, or with `rating_source` (`tmdb`, `tvmaze`, `imdb`, `rotten_tomatoes` or `metacritic`) that source's score only;
  - `rotten_tomatoes`, the Rotten Tomatoes score;
  - `played`, the caller's latest play of the item or of any episode or track in it;
- `order` (`asc` or `desc`; `title` defaults to ascending and the others to descending);
- `unwatched=true`: only titles the caller hasn't finished. For a show or artist, at least one episode or track is unwatched;
- `genre`: only titles with that genre;
- `fresh=true`: only titles with a Rotten Tomatoes score of 60% or more.

Titles missing the sorted value (no year, no rating, never played) SHALL come last in either order. Ties SHALL be ordered by title, so pages never overlap. The response SHALL be the page with the total count after filters. `GET /api/v1/libraries/{id}/genres` SHALL list the library's genres with how many titles have each, most used first. `GET /api/v1/libraries/{id}/items/index`, with the same search, sort, order and filters, SHALL list the groups of the listing in display order, each with its label, the position of its first title and its size:
- `title`: `#` or a letter `A`–`Z` (first character, articles ignored);
- `year`: the decade, or `Unknown`;
- `rating`: the whole score out of 10 (from `rating_source` when given), or `Unrated`;
- `rotten_tomatoes`: the score by tens (`90%`, `80%`…), or `Unrated`;
- `added`: the year added;
- `played`: the year last played, or `Never`.

#### Scenario: Search
- **WHEN** a client lists items with `q=matrix`
- **THEN** only items whose title contains "matrix" in any letter case are returned, with the matching total

#### Scenario: Best rated first
- **WHEN** a client lists a library with `sort=rating`
- **THEN** the highest-rated titles come first and titles without a rating come last

#### Scenario: Unwatched in one genre
- **WHEN** a client lists with `unwatched=true&genre=Drama`
- **THEN** only dramas the caller hasn't finished are returned, with their total

#### Scenario: Sort ignores articles
- **WHEN** a library has "The Matrix", "Alien" and "Zodiac"
- **THEN** the order is "Alien", "The Matrix", "Zodiac"

#### Scenario: Where M starts
- **WHEN** a client asks for the index of a library sorted by title
- **THEN** the "M" group's position is the position of the first title starting with M in the listing

#### Scenario: Fresh, best first
- **WHEN** a client lists with `sort=rotten_tomatoes&fresh=true`
- **THEN** only titles scored 60% or more on Rotten Tomatoes come, highest first

#### Scenario: Score on the tile
- **WHEN** a movie with a Rotten Tomatoes score of 88% shows as a poster tile
- **THEN** its caption reads its year then "RT 88%"

#### Scenario: Rating by one source
- **WHEN** a client lists items with `sort=rating&rating_source=imdb`
- **THEN** titles are ordered by their IMDb score, and titles without one come last
