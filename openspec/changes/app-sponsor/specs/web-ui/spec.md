## ADDED Requirements

### Requirement: Sponsor Lithium from the app
Outside TVs, the app SHALL offer "Sponsor Lithium" in the profile menu, on the phone's You page and on the About page. It opens a dialog to choose how often (one time or monthly) and an amount (5, 10, 25 or 50 US dollars, or another whole amount from 1). "Continue on GitHub Sponsors" SHALL open GitHub Sponsors' checkout for that amount and frequency in the browser; an amount that isn't a whole number from 1 SHALL be refused with a message. TV mode, TV app shells and TV browsers SHALL NOT offer it.

The profile menu SHALL list, from the top: About; Request a feature, Declare an issue, Sponsor Lithium; the servers the person manages; Settings, Customize the sidebar, Offline and Your other apps when they apply; Switch profile last.

#### Scenario: A monthly sponsorship
- **WHEN** a person opens Sponsor Lithium from the profile menu, chooses Monthly and enters 12
- **THEN** Continue on GitHub Sponsors opens `https://github.com/sponsors/Element-3-Labs/sponsorships?frequency=recurring&amount=12`

#### Scenario: A bad amount
- **WHEN** the amount is 0 or 2.5
- **THEN** the dialog says what is wrong and opens nothing

#### Scenario: On a TV
- **WHEN** the app runs in TV mode
- **THEN** neither the profile menu nor the About page offers Sponsor Lithium
