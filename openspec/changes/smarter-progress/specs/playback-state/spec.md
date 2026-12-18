## MODIFIED Requirements

### Requirement: Progress reporting
`PUT /api/v1/items/{id}/progress` with a position and the item's duration (seconds) SHALL store the position and the time of play for the signed-in user only, on playable items (movie, episode, track, video). A movie, episode or video SHALL keep the position only past 5% of the duration and at least 120 seconds; before that its resume position SHALL be 0, while the play is still recorded. When the position reaches where the item's credits start (as found for its files, when that lies between 70% and 100% of the duration), or else 90% of the duration, the item SHALL become watched, its play count SHALL increase by one, and its resume position SHALL reset to 0. Reports of plays made offline SHALL follow the same rules. Negative or non-finite values SHALL respond `400`; other item kinds SHALL respond `400`.

#### Scenario: Resume later
- **WHEN** a user reports position 1200 of 6000 seconds for a movie
- **THEN** the movie shows resume position 1200 for that user, and no position for other users

#### Scenario: A look leaves no resume
- **WHEN** a user reports position 10 of 6000 seconds for a movie
- **THEN** its resume position is 0, it isn't in their continue watching list, and the play is in their history

#### Scenario: Finishing marks watched
- **WHEN** a user reports position 5700 of 6000 seconds
- **THEN** the movie is watched, its play count is 1 and its resume position is 0

#### Scenario: The credits mark it watched
- **WHEN** a movie's credits start at 5400 of 6000 seconds and a user stops at 5450
- **THEN** the movie is watched

### Requirement: Continue watching
`GET /api/v1/me/continue` SHALL list the signed-in user's playable items that have a resume position and are not watched, except songs (they start over), most recently played first, at most 20, only from libraries the user can see. A title played for less than 5% of its length or 2 minutes has no resume position, so it isn't listed.

#### Scenario: Half-watched movie
- **WHEN** a user stopped a movie half-way
- **THEN** the movie is first in their continue watching list, and not in other users' lists

#### Scenario: Songs aren't continued
- **WHEN** a user stopped a song half-way
- **THEN** it isn't in their continue watching list
