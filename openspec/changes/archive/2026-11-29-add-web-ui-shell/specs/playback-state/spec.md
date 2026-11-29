# Spec Delta

## MODIFIED Requirements

### Requirement: User state in item responses
Item responses SHALL include, for the signed-in user, the resume position, the duration last reported with progress (or `null`), whether the item is watched, the play count and the last played time. For items with children they SHALL include the number of playable items below that are not watched.

#### Scenario: Unwatched count
- **WHEN** a user watched 3 of 10 episodes of a show
- **THEN** the show reports 7 unwatched items for that user

#### Scenario: Resume bar
- **WHEN** a user reported position 1200 of 6000 seconds
- **THEN** the item reports position 1200 and duration 6000, so a client can draw 20% progress
