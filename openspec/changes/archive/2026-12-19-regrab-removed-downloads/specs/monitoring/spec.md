# Spec Delta

## MODIFIED Requirements

### Requirement: Automatic search and grab
Lithium SHALL search for wanted targets:
- when they are added, unless the admin turns it off;
- on demand;
- every 15 minutes from indexers' recent-release feeds.

It SHALL grab the highest-scoring accepted torrent release whose title matches the target. It SHALL never grab a release that is in Downloads, whose download finished, or that was replaced with Find another release, and never search a target that has an active download. A release whose download was removed by hand before it finished SHALL be grabbable again. Season packs SHALL be grabbed only when every aired, monitored episode of the season is missing.

#### Scenario: Grab on add
- **WHEN** a movie is added and an indexer has an accepted release for it
- **THEN** a download linked to the movie starts

#### Scenario: Rejected releases only
- **WHEN** every found release is rejected by the profile
- **THEN** nothing is grabbed and the movie stays `missing`

#### Scenario: Removed before it finished
- **WHEN** the owner removes a wanted title's download before it finished and searches again
- **THEN** the same release can be grabbed again

#### Scenario: Finished or replaced
- **WHEN** a release's download finished, or was replaced with Find another release, and the title is searched again
- **THEN** that release is not grabbed
