# notifications Specification

## Purpose
TBD - created by archiving change whatsapp. Update Purpose after archive.

## Requirements

### Requirement: A WhatsApp number linked to the server
Admins SHALL link one WhatsApp number to the server in Server → Settings → Notifications, by QR code or by pairing code, see whether it is connected and as which number, and unlink it. Only admins SHALL see or change it. The session SHALL survive a restart.

#### Scenario: Linking by QR code
- **WHEN** an admin starts linking and scans the QR code with WhatsApp
- **THEN** the card shows the number as connected

#### Scenario: Not an admin
- **WHEN** someone who isn't an admin asks for the linked number or its groups
- **THEN** the server answers 403

#### Scenario: Unlinking
- **WHEN** an admin unlinks the number
- **THEN** the session is removed and WhatsApp channels fail with "No WhatsApp number is linked"

### Requirement: WhatsApp channels
A person SHALL be able to add a WhatsApp channel with a phone number, and an admin a server channel that posts to one of the linked number's groups, picked from a list. Both SHALL send from the linked number. Without a linked number the kind SHALL be shown but not choosable, saying an admin links a number first.

#### Scenario: A personal channel
- **WHEN** a person adds WhatsApp with +41 79 123 45 67 and presses Test
- **THEN** the linked number sends the test message to that number

#### Scenario: A group
- **WHEN** an admin adds a WhatsApp server channel and picks the group "Family"
- **THEN** notifications that channel carries are posted in "Family"

#### Scenario: Nothing linked
- **WHEN** no number is linked
- **THEN** the WhatsApp kind is greyed out with why
