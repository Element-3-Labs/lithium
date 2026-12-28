## ADDED Requirements

### Requirement: A closed player lets go of its requests
When a player closes or changes track, the app SHALL stop its requests for subtitles and their timing, and a closed video SHALL stop asking for its stream.

#### Scenario: Another film at once
- **WHEN** a person closes a film while its subtitles are still being read, and starts another
- **THEN** nothing is asked for the first any more, and the second starts without waiting for it
