# Spec Delta

## Purpose
Lets people send a feature request or an issue report to the Lithium team from inside the app, and defines the website endpoint that receives those messages without a robot check.

## ADDED Requirements

### Requirement: Feedback from the app
The app SHALL offer "Request a feature" and "Declare an issue" in the profile menu and in the command palette. Each SHALL open a dialog with the same fields as the website's: a feature request takes a title and a description; an issue takes what happened, optional steps, where it happened (from the website's fixed list) and an optional version; both take an optional email, filled in with the email of the person's profile when it has one, which they can change or clear. The dialog SHALL work with a keyboard or a D-pad alone: focus starts on its first field, Escape or Back closes it, and focus returns to what opened it.

#### Scenario: Request a feature from the app
- **WHEN** a person opens "Request a feature" from the profile menu, fills in a title and a description, and sends
- **THEN** the dialog says the message reached the team

#### Scenario: Email from the profile
- **WHEN** a person whose profile has the email alex@example.com opens "Declare an issue"
- **THEN** the email field holds alex@example.com

#### Scenario: Close with Back
- **WHEN** the dialog is open on a TV and the person presses Back
- **THEN** the dialog closes and focus returns to the menu item that opened it

### Requirement: Platform and version sent by the app
The dialog SHALL NOT ask where the issue happened or which version: the app SHALL send them with every issue, diagnostics on or off. The platform comes from the app around the page: "Web browser" in a browser; "macOS", "Windows" or "Linux" in the desktop app; "Fire TV" or "Android TV / Google TV" in the Android app; "Samsung TV", "LG TV" or "Xbox" in those apps. The version is the app's version.

#### Scenario: Issue from the LG TV app
- **WHEN** a person sends an issue from the LG TV app at version 0.2.0
- **THEN** the message says it happened on "LG TV" at version 0.2.0, without the dialog asking

### Requirement: Sending errors
If the message is refused or can't be sent, the dialog SHALL stay open with what the person wrote and show the reason: the field to fix, the hourly limit, or that it couldn't be sent and to try again. When the device is offline, it SHALL say to check the connection.

#### Scenario: Limit reached
- **WHEN** a person sends a sixth message within an hour
- **THEN** the dialog says too many messages were sent and to try again later, and keeps the text

### Requirement: App feedback endpoint
lithium.stream SHALL accept app messages at `POST /api/app-feedback`, with the same checks as the website's endpoint (required fields, lengths, control characters removed, email format, platform from the fixed list) and no robot check. It SHALL answer cross-origin requests from any origin, including preflight requests. It SHALL accept at most 5 messages an hour from one IP address and refuse more with status 429. Each accepted message SHALL be emailed to the team like a website message, with a subject that starts with "[App]". It SHALL keep no copy of the message and SHALL NOT record or log IP addresses; the counter for the limit SHALL hold only a one-way hash of the address and expire within an hour.

#### Scenario: Issue reaches the team
- **WHEN** the app sends a valid issue on "LG TV"
- **THEN** an email with the subject "[App] [Issue] LG TV: …" reaches the team

#### Scenario: Invalid message
- **WHEN** the app sends an issue without a platform
- **THEN** the endpoint answers 400 with "Choose where it happened." and nothing is sent

#### Scenario: Sixth message in an hour
- **WHEN** a sixth valid message comes from the same IP address within an hour
- **THEN** the endpoint answers 429 and nothing is sent

#### Scenario: Preflight from the desktop app
- **WHEN** the desktop app sends an OPTIONS preflight to `/api/app-feedback`
- **THEN** the endpoint allows POST with a JSON body from that origin
