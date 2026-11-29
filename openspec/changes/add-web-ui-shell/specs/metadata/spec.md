# Spec Delta

## ADDED Requirements

### Requirement: Artwork palette
When a poster is stored for an item, the server SHALL derive a palette from it: a `background` colour dark enough for light text (WCAG AA for white text), an `accent` colour that is vivid and has at least 3:1 contrast against that background, and a `text` colour for use on the accent. Item responses SHALL include the palette as `colors` (hex values), or `null` when the item has no poster. Replacing the poster SHALL replace the palette.

#### Scenario: Poster palette
- **WHEN** a mostly deep-blue poster with an orange title is downloaded
- **THEN** the item's `colors` has a dark blue background and an orange accent

#### Scenario: Readable on any poster
- **WHEN** a nearly white poster is downloaded
- **THEN** its background colour is still dark enough for white text
