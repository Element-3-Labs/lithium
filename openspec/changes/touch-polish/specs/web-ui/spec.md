## ADDED Requirements

### Requirement: Touch use on phones
On a phone, no page the phone layout reaches SHALL scroll sideways, and what a mouse reaches by hover SHALL be reachable by touch. On touch screens, switches SHALL take taps over an area at least 44 px tall.

#### Scenario: The calendar on a phone
- **WHEN** someone opens the calendar at 390 px wide
- **THEN** the week scrolls sideways inside its strip and the page itself doesn't

#### Scenario: The video's card by touch
- **WHEN** someone holds the video player's title
- **THEN** its info card shows, without opening the title's page
