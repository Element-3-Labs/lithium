## ADDED Requirements

### Requirement: Favorites and Later
Each person SHALL have a Favorites and a Later playlist on each server, made the first time they're asked for, taking any media. They SHALL NOT be shared, renamed or deleted (`409`), and SHALL be listed first. Movie, episode and clip pages SHALL have Favorite and Later toggles, and track, movie, episode and clip menus SHALL add to or remove from them.

#### Scenario: Made once
- **WHEN** a person asks for their Later playlist twice
- **THEN** both answers are the same playlist

### Requirement: Later empties itself
When a person finishes a title (watched past the end threshold, or a track played to the end) or marks it watched, it SHALL leave their Later playlist, unless they chose to keep finished titles there.

#### Scenario: Watched
- **WHEN** a movie in someone's Later is watched to the end
- **THEN** it is no longer in their Later
