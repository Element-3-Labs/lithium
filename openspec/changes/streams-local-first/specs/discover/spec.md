# Spec Delta

## ADDED Requirements

### Requirement: Here or streamable
`POST /api/v1/items/presence` SHALL say, per title, how the person has it: `here` (a folder copy, which wins), `stream` (a visible streaming copy), `checking` (a streaming copy whose first check runs) or `none`. `POST /items/present` keeps its yes-or-no answer for older clients. Discover tiles and Calendar entries SHALL show "Available" for a folder copy and the Stream flag for a streamable title.

#### Scenario: Streamable on Discover
- **WHEN** a Discover row shows a movie that only a streaming library holds, available
- **THEN** its tile carries the Stream flag
