## ADDED Requirements

### Requirement: Titles always show as tiles
When the model's answer has no tiles, the server SHALL show as tiles the titles its tools returned during that answer which the reply names (whole words, any case), in the order the reply names them, among titles the person may see. A title inside a longer one at the same place SHALL count as the longer one. List lines of the reply that name a title shown as a tile SHALL be left out, with a heading line ending in ":" over them, and markdown emphasis and headings SHALL be stripped from the reply.

#### Scenario: A plain-text answer
- **WHEN** the model answers "1. **28 Days Later** (2002) - …" in plain text after finding that film
- **THEN** the answer shows 28 Days Later as a tile, and the reply keeps only the sentences around the list

#### Scenario: A short title in a word
- **WHEN** the reply says "something upbeat" and the tools found the film "Up"
- **THEN** "Up" is not shown as a tile

### Requirement: The assistant reads what a title holds
The assistant's `get_title` tool SHALL return a title's details with what it holds: an artist's albums, an album's tracks, a show's seasons, a season's episodes, among what the person may see, and its credits.

#### Scenario: An artist's albums
- **WHEN** a person asks for the Muse albums they have, and the model reads the artist Muse with `get_title`
- **THEN** it gets Muse's albums, and they show as tiles

### Requirement: The apps never speak
No app SHALL say anything aloud: assistant answers and voice command replies SHALL only show on screen, whether asked by typing or by voice.

#### Scenario: Asked by voice
- **WHEN** a person asks the assistant by voice
- **THEN** the answer shows in the panel and nothing is said
