## MODIFIED Requirements

### Requirement: Item details in responses
Item responses SHALL include `runtime`, `tagline`, `studios` and `scores` (empty when unknown). Item details SHALL also include `credits`. An album's or a song's item SHALL include `artist_name`, its artist's name, wherever it's listed, and the apps SHALL show it in the album's tile caption with its year ("Artist · Year"), except on its artist's own page.

#### Scenario: Show page data
- **WHEN** a client gets a matched show
- **THEN** the response has its TVmaze score, network and cast

#### Scenario: An album names its artist
- **WHEN** Home's Recently added lists Muse's album "Origin of Symmetry" (2001)
- **THEN** its item has `artist_name` "Muse" and its tile reads "Muse · 2001"
