## ADDED Requirements

### Requirement: Donations through Open Collective
The donate page SHALL send donors to the Lithium collective on Open Collective with the chosen amount in USD, and Open Collective SHALL return them to the thank-you page. The site SHALL hold no payment key.

#### Scenario: A donation
- **WHEN** a visitor picks "Other", types 12,50 and presses Enter
- **THEN** the browser opens `https://opencollective.com/lithium-stream/donate?amount=12.5&interval=oneTime&redirect=<site>/donate/thanks/`

#### Scenario: A bad amount
- **WHEN** the amount is under 1.00 or not a number
- **THEN** the page says so inline and stays

### Requirement: Supporters board from Open Collective
The supporters board SHALL list the collective's backers with a public profile, ranked by their total in USD, with their public message. Incognito or nameless backers SHALL only be counted. Backers a maintainer listed in `HIDDEN_BACKERS` SHALL not appear.

#### Scenario: Incognito backer
- **WHEN** Mia gives incognito and Leo gives $35 publicly
- **THEN** the board lists Leo with $35 and says one incognito supporter
