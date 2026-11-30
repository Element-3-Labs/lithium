## ADDED Requirements

### Requirement: Numeric season folders
In a shows library, a folder named with 1 or 2 digits inside a show folder SHALL be read as that season's folder.

#### Scenario: Season folder "01"
- **WHEN** `Breaking Bad/01/E02 Cat's in the Bag.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 2 are indexed

#### Scenario: Show named with a number
- **WHEN** `24/S02E01.mkv` is scanned
- **THEN** it is indexed under show "24", season 2
