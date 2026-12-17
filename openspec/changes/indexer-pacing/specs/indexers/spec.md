## ADDED Requirements

### Requirement: Requests to a site are paced
Requests to one site added from a definition SHALL go one at a time, at least the definition's `requestDelay` apart, and at least 1 second apart when it sets none.

#### Scenario: A definition asks for 2 seconds
- **WHEN** a search needs three pages of a site whose definition sets `requestDelay: 2`
- **THEN** the pages are asked for at least 2 seconds apart

#### Scenario: Two searches at once
- **WHEN** two searches ask the same site at the same time
- **THEN** its requests still go one at a time, paced

### Requirement: The server's own searches respect a site's rest
After a site limits requests (429) or stops Lithium at a browser check, searches the server starts on its own SHALL skip it until its rest ends, and the rest SHALL outlive a restart. A search a person starts for one title SHALL still go through.

#### Scenario: Search all missing while a site rests
- **WHEN** C411 answered 429 and an admin chooses Search all missing
- **THEN** the other sites are searched and C411 is not, until its rest ends

#### Scenario: Search now while a site rests
- **WHEN** C411 rests and an admin chooses Search now on one title
- **THEN** C411 is searched too

#### Scenario: Restarted while resting
- **WHEN** the server restarts during C411's rest
- **THEN** C411 still rests until the same time
