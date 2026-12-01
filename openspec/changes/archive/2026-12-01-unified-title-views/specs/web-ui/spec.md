## ADDED Requirements

### Requirement: One look for title pages
A title in a library and a title on Discover that no server has SHALL use the same building blocks:
- the header: cover, title, facts, scores, overview, the main buttons and one "More actions";
- an album's tracks: rows that play or pause from the row, with a length and one "⋯";
- an artist's albums as tiles;
- episodes as rows (with season pills when there are several seasons);
- the cast as a row of portraits.

A Discover track without a preview SHALL be shown dimmed and disabled, marked "No preview".

#### Scenario: Same album rows
- **WHEN** a person opens an album in a library and an album on Discover
- **THEN** both list their tracks as single row controls with a length and one "⋯"
