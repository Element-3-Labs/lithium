## ADDED Requirements

### Requirement: Remove every completed download at once
The Downloads page SHALL offer to remove all completed downloads. It SHALL ask first, and say that downloads still seeding stop even if their seed goal is not reached. Their files SHALL stay.

#### Scenario: One still seeding
- **WHEN** an admin chooses Remove completed while one completed download still seeds
- **THEN** the confirmation says it stops now even if its seed goal (ratio or time) is not reached, and nothing is removed until confirmed
