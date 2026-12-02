## ADDED Requirements

### Requirement: Sign-in by approval
The sign-in screen SHALL offer "Ask my other devices" next to the password when the server allows it. A server setting SHALL turn approval on or off, on by default; when off, the option SHALL be hidden and the request endpoints SHALL respond `404`. Remote accounts SHALL NOT sign in this way.

#### Scenario: Turned off
- **WHEN** an admin turns approval off
- **THEN** the sign-in screen shows only the password, and requests answer `404`
