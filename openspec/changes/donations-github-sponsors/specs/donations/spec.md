## ADDED Requirements

### Requirement: Donations through GitHub Sponsors
The donate page SHALL send donors to the Element-3-Labs GitHub Sponsors checkout with a one-time frequency and the chosen amount in whole US dollars. The site SHALL hold no payment key and store nothing about donors.

#### Scenario: A donation
- **WHEN** a visitor picks "Other", types 12 and presses Enter
- **THEN** the browser opens `https://github.com/sponsors/Element-3-Labs/sponsorships?frequency=one-time&amount=12`

#### Scenario: A bad amount
- **WHEN** the amount is under 1, has cents, or is not a number
- **THEN** the page says so inline and stays

#### Scenario: No JavaScript
- **WHEN** a visitor without JavaScript picks 10 and submits
- **THEN** the browser opens the same checkout with `frequency=one-time&amount=10`

### Requirement: Supporters on GitHub
The donate page SHALL link to the GitHub Sponsors page for the list of supporters. The site SHALL NOT keep its own board.

#### Scenario: Seeing the supporters
- **WHEN** a visitor follows "See the supporters" from the home page or the donate page
- **THEN** they reach a link to `https://github.com/sponsors/Element-3-Labs`
