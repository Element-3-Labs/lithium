## MODIFIED Requirements

### Requirement: Continue watching
`GET /api/v1/me/continue` SHALL list the signed-in user's playable items that have a resume position and are not watched, except songs (they start over), and each show watched in the last 90 days whose episode after the furthest one watched exists and isn't started (a started one is listed itself, so a show comes once). Such a show SHALL be listed as the show, with `up_next`: that episode's season and episode numbers and its title. The list SHALL be most recently played first (a show by its latest played episode), at most 20, only from libraries the user can see. The apps SHALL caption such a show "Next: S01E04 · <title>", and its tile SHALL open the show's page, whose Play button plays that episode; the show SHALL stay in "New episodes for you" too.

#### Scenario: Half-watched movie
- **WHEN** a user stopped a movie half-way
- **THEN** the movie is first in their continue watching list, and not in other users' lists

#### Scenario: Songs aren't continued
- **WHEN** a user stopped a song half-way
- **THEN** it isn't in their continue watching list

#### Scenario: Between two episodes
- **WHEN** a user watched S01E01 to S01E03 of a show to their end
- **THEN** Continue watching lists the show, captioned "Next: S01E04 · <title>", and choosing it opens the show page with "Play S1 · E4"

#### Scenario: The next episode started
- **WHEN** that user then stops S01E04 half-way
- **THEN** Continue watching lists S01E04, and not the show as well
