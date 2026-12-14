## ADDED Requirements

### Requirement: Diagnostic reports kept privately for the team
When an issue report with a diagnostic report is posted on GitHub, lithium.stream SHALL store the report privately for 90 days and the issue SHALL give only its reference. The report SHALL be readable only with the team's secret; any other request SHALL be refused without saying whether the report exists.

#### Scenario: The agent reads a report
- **WHEN** a request for a kept report's reference carries the team's secret
- **THEN** the report is returned, not cached

#### Scenario: Someone else asks
- **WHEN** a request carries no secret or a wrong one
- **THEN** it is refused with 401, whether or not the reference exists

### Requirement: Privacy notice when declaring an issue
"Declare an issue" SHALL say that no private data is published online, and that the email and the diagnostics are stored securely and only the Lithium team can read them (the website, which sends no diagnostics, names the email only).

#### Scenario: Opening the dialog
- **WHEN** the person opens Declare an issue
- **THEN** the notice "No private data is published online." shows
