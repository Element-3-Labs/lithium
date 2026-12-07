## ADDED Requirements

### Requirement: Next page link
Topic and feature pages SHALL end with a link to the next page, drawn without a card: a hairline above, a "Next" label, the next page's title and description, and a round arrow. The whole block SHALL be one link with a visible keyboard focus ring.

#### Scenario: Hovering the next link
- **WHEN** a visitor hovers or focuses the next link
- **THEN** the title turns amber and the arrow fills amber and moves forward

#### Scenario: Reading on a phone
- **WHEN** the page is 390 px wide
- **THEN** the title, description and arrow fit without horizontal overflow
