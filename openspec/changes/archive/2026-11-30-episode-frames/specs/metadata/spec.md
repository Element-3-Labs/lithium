## ADDED Requirements

### Requirement: Episode pictures
Episodes SHALL NOT take images from metadata providers. An episode with a media file SHALL list a `poster_url`. Its image SHALL be, in order: the owner's picture next to the episode; otherwise a frame of the episode's video taken about 20% into it, made on the first request and then served from the server's cache; otherwise the show's backdrop. A file whose frame cannot be made SHALL NOT be tried again until the file changes. At most two frames SHALL be made at the same time. An episode's colours SHALL be its season's, or its show's when the season has none. Episode images stored from providers before this change SHALL be removed, except files the owner put there.

#### Scenario: First look at a season
- **WHEN** a user opens a season whose episodes have files and no pictures of their own
- **THEN** each episode row shows a frame of that episode, and asking again serves the same frame from the cache

#### Scenario: Matching episodes downloads nothing
- **WHEN** a show matches on TVmaze and TVmaze has stills for its episodes
- **THEN** the episodes get their titles and overviews, and no episode image is downloaded

#### Scenario: Unreadable video
- **WHEN** FFmpeg cannot read an episode's file
- **THEN** the episode's picture is the show's backdrop, and FFmpeg is not run again for that file

#### Scenario: Season colours
- **WHEN** a season has colours from its poster
- **THEN** its episodes list the same colours
