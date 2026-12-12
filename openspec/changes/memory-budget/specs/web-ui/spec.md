## ADDED Requirements

### Requirement: Artwork far from the screen holds no picture
Server artwork that is far from the screen (about two screens away, or on a page kept out of sight) SHALL let go of its picture and keep its place, size and focus target; it SHALL show its picture again as it comes near. A long session in a large library therefore holds pictures only for what is on and near the screen, on every version of the app.

#### Scenario: Scrolling to the end of a large library
- **WHEN** a person scrolls a library of many films from its start to its end
- **THEN** the posters far above the screen hold no picture, and the number of pictures on the page stays about what fits in a few screens

#### Scenario: Scrolling back up
- **WHEN** they scroll back to the start
- **THEN** the first posters show their pictures again, and no tile changed size or position
