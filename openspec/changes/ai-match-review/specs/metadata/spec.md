## ADDED Requirements

### Requirement: AI matches are marked with a confidence
A title matched with an AI model's help SHALL be marked as AI matched, with a confidence from 0 to 100: the model's certainty about what the file is. The search's own doubts about the match SHALL show next to it. A match chosen by a person (Fix match) SHALL no longer be marked AI matched, and neither shall a match found later without the model.

#### Scenario: A file name the search can't read
- **WHEN** the model says "Neo.Wakes.1999.1080p.mkv" is The Matrix (1999), 90% sure
- **THEN** the movie is matched to The Matrix and marked AI matched at 90

### Requirement: Reviewing AI matches
Admins SHALL have a page listing the AI matches not checked yet, most confident first, each with its confidence, file and library. From it they SHALL be able to:
- validate every listed match at or above a confidence they choose, in one action that says how many it covers;
- validate one match ("Looks right");
- fix one match, moving on to the next.

A validated or fixed match SHALL leave the list.

#### Scenario: Validating the sure ones
- **WHEN** an admin validates all AI matches at or above 85, with 40 of 52 there
- **THEN** those 40 are marked checked and leave the list, and the 12 below 85 stay to check by hand
