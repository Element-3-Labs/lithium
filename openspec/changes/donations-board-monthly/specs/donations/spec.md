## ADDED Requirements

### Requirement: One-time or monthly donations
The donate page SHALL let the donor choose One time (the default) or Monthly, and send the GitHub Sponsors checkout `frequency=one-time` or `frequency=recurring` with the amount in whole US dollars.

#### Scenario: A monthly donation
- **WHEN** a visitor chooses Monthly, keeps 25 and submits
- **THEN** the browser opens `https://github.com/sponsors/Element-3-Labs/sponsorships?frequency=recurring&amount=25`

#### Scenario: Monthly without JavaScript
- **WHEN** a visitor without JavaScript chooses Monthly and 10 and submits
- **THEN** the browser opens the checkout with `frequency=recurring&amount=10`

### Requirement: Supporters board
The donate page SHALL list the public GitHub sponsors, highest lifetime total first (one-time and monthly together), with their avatar and name linking to their GitHub profile, and SHALL NOT show or send any amount. A sponsor with any private sponsorship SHALL only be counted. Logins in `HIDDEN_SPONSORS` SHALL NOT appear.

#### Scenario: The board
- **WHEN** GitHub reports public sponsors who gave 50 and 5 dollars, and 3 private sponsors
- **THEN** the page lists the first above the second, says "And 3 private supporters", and `/api/board` contains no amount

#### Scenario: GitHub unreachable
- **WHEN** the token is missing or GitHub fails
- **THEN** `/api/board` answers 503 and the page says the list isn't available right now, with the link to GitHub Sponsors
