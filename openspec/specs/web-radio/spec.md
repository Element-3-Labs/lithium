# web-radio Specification

## Purpose
TBD - created by archiving change radio-colors. Update Purpose after archive.

## Requirements

### Requirement: Colours of stations and radios
When a station's logo or a radio's mosaic is saved, the server SHALL store its colours (`colors` on the item), and clear them when the picture goes. Ready-made radios SHALL carry `colors`, those of the first of their albums that has some, else none. A station, radio or ready-made radio tile, focused or hovered, SHALL tint the page with its colours, and a playing station SHALL theme the app as a playing song does (not on TVs).

#### Scenario: A radio's colours
- **WHEN** an admin makes a radio whose albums have covers
- **THEN** the radio has the colours of its mosaic, and focusing its tile tints the page with them until the focus leaves

#### Scenario: Ready-made radios
- **WHEN** the first album of a ready-made radio has colours
- **THEN** `GET /radio/suggested` gives them as the radio's `colors`
