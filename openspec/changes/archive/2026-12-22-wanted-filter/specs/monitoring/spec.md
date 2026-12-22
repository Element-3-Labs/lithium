## ADDED Requirements

### Requirement: Filtering Wanted
The Wanted page SHALL have a search field above its list that filters it as the person types, ignoring case and accents: movies and shows by title, albums by title or artist, and on Music the artist tiles by the artist's name or the title of one of their wanted albums (an artist's page lists only the matching albums when their name doesn't match). The text SHALL be kept in the address (`q`), stay when switching between Movies, Shows and Music, and be cleared by the field's clear button or Escape. When nothing matches, the page SHALL say "Nothing wanted matches “…”." and offer to clear the search. The field SHALL be reachable with a D-pad.

#### Scenario: Finding a movie
- **WHEN** Heat and The Matrix are wanted and the person types "mat" in the Wanted search
- **THEN** only The Matrix is listed, and the address has `q=mat`

#### Scenario: An artist through one of their albums
- **WHEN** "Homework" by Daft Punk is wanted and the person types "homework" on Music
- **THEN** the Daft Punk tile is listed

#### Scenario: Nothing matches
- **WHEN** the person types "zzz"
- **THEN** the page says "Nothing wanted matches “zzz”." with Clear search, which brings the whole list back
