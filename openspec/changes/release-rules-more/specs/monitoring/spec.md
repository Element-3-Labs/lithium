# Spec Delta

## ADDED Requirements

### Requirement: Wait for a better release
When a profile sets hours to wait and the best accepted release for a target is below the cutoff, automatic searches SHALL grab nothing until that many hours after the first such release appeared. A release at the cutoff SHALL be grabbed at once, and a person's Search now SHALL never wait. The releases list SHALL say how long is left.

#### Scenario: Waiting, then grabbed
- **WHEN** the profile waits 2 hours and only a 720p release below the cutoff is found
- **THEN** the automatic search grabs nothing, and a search after the 2 hours grabs it

#### Scenario: Search now
- **WHEN** a person presses Search now during the wait
- **THEN** the best accepted release is grabbed
