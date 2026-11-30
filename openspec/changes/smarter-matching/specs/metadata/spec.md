## MODIFIED Requirements

### Requirement: Automatic matching
After every scan, and on server start, the server SHALL process items whose metadata is `pending`, and items `failed` more than one hour ago, in the background. Movies SHALL be matched by title and year, shows by title, artists by name, albums by title and artist. The provider's candidates SHALL be scored rather than taken in order:
- **title:** case, punctuation, accents and articles ignored; the original title counts too;
- **year:** exact best, ±1 close; any other year counts against a candidate without ruling it out;
- **popularity;**
- **runtime:** for movies, the file's real duration against the candidate's runtime.

The best candidate SHALL win. The item SHALL keep a match confidence (0–100) and the reasons that count against it. A match with confidence under 60, or with a close runner-up, is *doubtful*. A match SHALL set the canonical title, overview, year or air date, genres, external ids, poster and backdrop when the provider has them, and status `matched`. No result SHALL set `unmatched`; a provider or network error SHALL set `failed`. The title parsed from the file SHALL keep identifying the item in later scans.

#### Scenario: Movie match
- **WHEN** "The Matrix" (1999) is pending and a TMDB key is set
- **THEN** it becomes `matched` with TMDB's overview, poster and its TMDB and IMDb ids

#### Scenario: A remaster's year
- **WHEN** `SEVEN (2020)/SEVEN (2020).mkv` runs 127 minutes and TMDB has *Se7en* (1995, 127 min, very popular) and *Seven* (2020, 92 min)
- **THEN** it matches *Se7en* (1995) and is doubtful because the year differs from the file's

#### Scenario: Provider down
- **WHEN** a provider request fails
- **THEN** the item is `failed`, and is retried after at least one hour

### Requirement: Refresh and manual match
`POST /api/v1/items/{id}/metadata/refresh` (admins) SHALL re-run automatic matching for a movie, show, artist or album and, for a show, its seasons and episodes. `PUT /api/v1/items/{id}/metadata/match` with a provider id (TMDB id for movies, TVmaze id for shows, MusicBrainz id for artists and albums) SHALL match the item to exactly that entry. An id the provider does not know SHALL respond `400`. A manual match SHALL count as checked, with confidence 100. For admins:
- `GET /api/v1/items/{id}/metadata/candidates?q=&year=` SHALL return the provider's scored results for the item's kind, with poster, title, year and overview, the current match marked;
- `POST /api/v1/items/{id}/metadata/confirm` SHALL mark the current match as checked;
- `GET /api/v1/matches?library=` SHALL list the server's unmatched and doubtful titles not yet checked, least confident first, with the file, the current match, the reasons and the best alternative.
- `POST /api/v1/matches/check?library=` SHALL queue every match never judged (except ids from the person's own `.nfo` files) to be weighed against the provider's other candidates in the background. This keeps the match and flags it, with the better candidate, when another one fits clearly better. A refresh of such a title SHALL do the same. Films SHALL be judged against the title and year their file names give.

#### Scenario: Fix a wrong match
- **WHEN** an admin matches a movie to TMDB id 603
- **THEN** the item shows TMDB entry 603's title, overview and poster

#### Scenario: Confirm a doubtful match
- **WHEN** an admin confirms the match of a doubtful title
- **THEN** it no longer appears in `GET /matches`
