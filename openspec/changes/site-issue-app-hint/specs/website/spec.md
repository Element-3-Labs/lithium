## ADDED Requirements

### Requirement: Point issue reports to the app
The website's "Declare an issue" dialog SHALL say, above its fields, that declaring the issue from the Lithium app is better, where to find it there, and that the app can attach a diagnostic report. The "Request a feature" dialog SHALL NOT show this note.

#### Scenario: Opening Declare an issue
- **WHEN** a visitor opens "Declare an issue" on the website
- **THEN** the note about declaring it from the app shows above "What happened?"

### Requirement: Form fields stand out from their surface
The site's text fields and selects SHALL have a background darker than the dialog or panel they sit on and a visible border, which strengthens on hover and focus.

#### Scenario: Fields in the feedback dialog
- **WHEN** the feedback dialog is open
- **THEN** each field is visibly distinct from the dialog's background
