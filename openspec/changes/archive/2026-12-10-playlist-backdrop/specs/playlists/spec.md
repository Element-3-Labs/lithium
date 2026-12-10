# Spec Delta

## ADDED Requirements

### Requirement: A playlist's backdrop
The playlist page SHALL show, faded behind it, the picture of the entry focused or hovered, else of the entry playing: a song its album's cover, a video its backdrop, else its poster. With neither, it SHALL show none.

#### Scenario: Hovering a song
- **WHEN** a person hovers a song on a playlist page
- **THEN** its album's cover shows behind the page, and goes when the pointer leaves

#### Scenario: A song playing
- **WHEN** a song of the playlist plays and no row is hovered or focused
- **THEN** its album's cover shows behind the page
