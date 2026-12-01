## ADDED Requirements

### Requirement: Smart playlists
A playlist SHALL be able to be defined by rules — kinds, library, genres, year range, added within N days, not watched yet, minimum rating, maximum length, order and a count of at most 500 — instead of what people add. Its contents SHALL be worked out when read, for each person as they may see the media, and every value from the rules SHALL be bound into the query, never written into it. Adding, removing or reordering SHALL be refused (`409`). Members with the Edit role SHALL change its rules; renaming stays the managers'. Invalid rules SHALL be refused (`400`).

#### Scenario: Unwatched films
- **WHEN** a smart playlist takes movies not watched yet, and one of them is watched
- **THEN** the playlist no longer lists it

#### Scenario: A genre that looks like SQL
- **WHEN** the rules ask for the genre `x') OR 1=1 --`
- **THEN** nothing matches

### Requirement: Editing rules with a live answer
The rule editor SHALL show how many titles match and the first ones as the rules change, and a smart playlist's page SHALL show its rules.

#### Scenario: Live count
- **WHEN** someone sets a smart playlist's rules to movies not watched yet
- **THEN** the editor says how many titles match before it is saved
