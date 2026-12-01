# playback-state Specification

## Purpose
Remembers, for each user separately, where they stopped in each item, what they have watched, and what they are in the middle of, so playback resumes anywhere.

## Requirements

### Requirement: Progress reporting
`PUT /api/v1/items/{id}/progress` with a position and the item's duration (seconds) SHALL store the position and the time of play for the signed-in user only, on playable items (movie, episode, track, video). When the position is past 90% of the duration the item SHALL become watched, its play count SHALL increase by one, and its resume position SHALL reset to 0. Negative or non-finite values SHALL respond `400`; other item kinds SHALL respond `400`.

#### Scenario: Resume later
- **WHEN** a user reports position 1200 of 6000 seconds for a movie
- **THEN** the movie shows resume position 1200 for that user, and no position for other users

#### Scenario: Finishing marks watched
- **WHEN** a user reports position 5700 of 6000 seconds
- **THEN** the movie is watched, its play count is 1 and its resume position is 0

### Requirement: Watched state
`PUT /api/v1/items/{id}/watched` and `DELETE /api/v1/items/{id}/watched` SHALL mark an item watched or unwatched for the signed-in user. For a show, season, artist or album the change SHALL apply to every playable item below it. Marking watched SHALL reset the resume position; marking unwatched SHALL also reset it.

#### Scenario: Mark a season watched
- **WHEN** a user marks season 1 of a show watched
- **THEN** every episode of season 1 is watched for that user

### Requirement: User state in item responses
Item responses SHALL include, for the signed-in user, the resume position, the duration last reported with progress (or `null`), whether the item is watched, the play count and the last played time. For items with children they SHALL include the number of playable items below that are not watched.

#### Scenario: Unwatched count
- **WHEN** a user watched 3 of 10 episodes of a show
- **THEN** the show reports 7 unwatched items for that user

#### Scenario: Resume bar
- **WHEN** a user reported position 1200 of 6000 seconds
- **THEN** the item reports position 1200 and duration 6000, so a client can draw 20% progress

### Requirement: Continue watching
`GET /api/v1/me/continue` SHALL list the signed-in user's playable items that have a resume position and are not watched, except songs (they start over), most recently played first, at most 20, only from libraries the user can see.

#### Scenario: Half-watched movie
- **WHEN** a user stopped a movie half-way
- **THEN** the movie is first in their continue watching list, and not in other users' lists

#### Scenario: Songs aren't continued
- **WHEN** a user stopped a song half-way
- **THEN** it isn't in their continue watching list
