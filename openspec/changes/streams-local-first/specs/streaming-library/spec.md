# Spec Delta

## ADDED Requirements

### Requirement: Unchecked titles are listed
A streaming library title whose first availability check hasn't run yet (`pending`) SHALL be visible like an available one: listed, searched, counted and openable, with `item.stream.state = "pending"`. A title checked and found with no playable release SHALL stay hidden as before.

#### Scenario: A new library
- **WHEN** a streaming movies library has 600 titles waiting for their first check and 45 available
- **THEN** browsing the library lists all 645, the waiting ones marked "Checking…"

#### Scenario: Nothing found
- **WHEN** a waiting title's check finds no release
- **THEN** it disappears from the library and from search

### Requirement: Check order
Titles from the provider lists SHALL be checked in list order: the trending list first, then popular, then the others, each page by page.

#### Scenario: Trending first
- **WHEN** a library's lists add 600 titles at once
- **THEN** the first check run takes the first titles of the trending list

### Requirement: Checked at once on demand
A title added on demand (`POST /libraries/{id}/titles`) SHALL be matched and checked right away, in the background, outside the search budget. Its stream state SHALL be published as it changes.

#### Scenario: Stream now
- **WHEN** a person adds a movie on demand while 500 titles wait for their check
- **THEN** its indexer check starts within seconds, not after the others

### Requirement: Local copies first
When a title has a copy in a folder library and one in a streaming library, Play SHALL play the folder copy without asking. The source picker SHALL list folder copies first and describe a stream by its release (quality and seeders) or its check state.

#### Scenario: Both copies
- **WHEN** a movie is in the Movies library and in a streaming library, and the person presses Play
- **THEN** the Movies file plays, and the picker under More lists it first and the stream as "Streams · 1080p · 40 seeders"

### Requirement: Stream now
A movie or show in no library SHALL offer "Stream now" when the person can see a streaming library of its kind. It adds the title on demand and opens its page, which shows the check and plays once a release is found.

#### Scenario: Not here
- **WHEN** a person opens a movie that no library holds and a streaming movies library exists
- **THEN** the page offers "Stream now" next to "Request to add"

### Requirement: Stream flag
Tiles of streaming titles SHALL carry a small flag: "Stream" when available and "Checking…" while pending. A title with a folder copy SHALL show "Available" instead, never both.

#### Scenario: In a library grid
- **WHEN** a streaming library is browsed
- **THEN** each tile shows "Stream" or "Checking…"
