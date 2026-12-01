## MODIFIED Requirements

### Requirement: Continue watching
`GET /api/v1/me/continue` SHALL list the signed-in user's playable items that have a resume position and are not watched, except songs (they start over), most recently played first, at most 20, only from libraries the user can see.

#### Scenario: Half-watched movie
- **WHEN** a user stopped a movie half-way
- **THEN** the movie is first in their continue watching list, and not in other users' lists

#### Scenario: Songs aren't continued
- **WHEN** a user stopped a song half-way
- **THEN** it isn't in their continue watching list
