## ADDED Requirements

### Requirement: The homepage thanks a sponsor
The homepage SHALL thank one public supporter, picked at random from the supporters board on each visit, with their avatar, their name linking to their GitHub profile, and the number of supporters, public and private together. It SHALL show nothing when the board lists no public supporter or can't be read. In dev mode it SHALL use sample sponsors, marked as such.

#### Scenario: Supporters on the board
- **WHEN** the board lists public supporters
- **THEN** the homepage thanks one of them, chosen at random

#### Scenario: No public supporter
- **WHEN** the board lists none, or fails
- **THEN** the section stays hidden

#### Scenario: Dev mode
- **WHEN** the site runs with `astro dev`
- **THEN** a sample sponsor is thanked, with a "Sample sponsor, dev only" mark
