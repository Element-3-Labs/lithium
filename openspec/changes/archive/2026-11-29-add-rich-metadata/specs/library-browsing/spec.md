## ADDED Requirements

### Requirement: Item details in responses
Item responses SHALL include `runtime`, `tagline`, `studios` and `scores` (empty when unknown). Item details SHALL also include `credits`.

#### Scenario: Show page data
- **WHEN** a client gets a matched show
- **THEN** the response has its TVmaze score, network and cast
