# Spec Delta

## ADDED Requirements

### Requirement: Here or streamable
`POST /api/v1/items/present` SHALL also say, per title, whether a visible streaming copy is available (`stream`), next to the existing answer. Discover tiles and Calendar entries SHALL show "Available" for a folder copy and the Stream flag for a streamable title.

#### Scenario: Streamable on Discover
- **WHEN** a Discover row shows a movie that only a streaming library holds, available
- **THEN** its tile carries the Stream flag
