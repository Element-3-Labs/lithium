## ADDED Requirements

### Requirement: Email settings
Admins SHALL set the server's outgoing email: SMTP host, port (default 587), security (STARTTLS by default, TLS, or none with a warning), username, password, from address and from name (default the server's name). The password SHALL be stored encrypted and never returned; the settings SHALL say whether one is set, and leaving it out of a change SHALL keep it. Without a host and a from address, email SHALL count as not set up.

#### Scenario: Password never returned
- **WHEN** an admin reads the email settings after saving a password
- **THEN** the reply says a password is set, and doesn't contain it

### Requirement: Test email
`POST /api/v1/settings/email/test` (admins) SHALL send a test message and answer with success, or with the SMTP server's error.

#### Scenario: Wrong password
- **WHEN** an admin sends a test with a wrong SMTP password
- **THEN** the reply carries the server's authentication error

### Requirement: Message format
Every email SHALL have a plain-text and an HTML part, name the server, and load nothing from elsewhere (no remote images, no tracking links).

#### Scenario: No tracking
- **WHEN** a code email is sent
- **THEN** it contains no remote image and no link that reports opening
