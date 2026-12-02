## ADDED Requirements

### Requirement: Sign-in by email code
When email is set up and the server setting allows it (on by default), the sign-in screen SHALL offer "Email me a code" and "Forgot password". When email isn't set up or the setting is off, both SHALL be hidden and the code endpoints SHALL answer `404`. Remote accounts SHALL NOT sign in this way.

#### Scenario: No email set up
- **WHEN** the server has no email settings
- **THEN** the sign-in screen offers no code by email
