## MODIFIED Requirements

### Requirement: Refresh and manual match
`POST /api/v1/items/{id}/metadata/refresh` (admins) SHALL re-run automatic matching for a movie, show, artist or album and, for a show, its seasons and episodes. `PUT /api/v1/items/{id}/metadata/match` with a provider id (TMDB id for movies, TVmaze id for shows, MusicBrainz id for artists and albums) SHALL match the item to exactly that entry. An id the provider does not know SHALL respond `400`. A manual match SHALL count as checked, with confidence 100. A fixed or confirmed match SHALL also be saved next to the media, so it survives renamed folders, a re-added library, a lost database and other apps:
- **No NFO, or only one Lithium wrote:** it SHALL be written. That's the full NFO when the library writes NFOs, otherwise a small one with just the title, year and ids, which is kept even with NFO writing off.
- **The owner's own NFO:** only its ids SHALL be replaced.
- **A folder that can't be written:** the fix SHALL stay on the server.

`ItemDetail.match_saved_to` SHALL name the NFO holding the fix, or be null. For admins:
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

#### Scenario: The fix comes back with the library
- **WHEN** an admin fixes *SEVEN* to TMDB 807, then removes the library and adds the folder again
- **THEN** it matches TMDB 807 again without a search, from `SEVEN (2020).nfo`
