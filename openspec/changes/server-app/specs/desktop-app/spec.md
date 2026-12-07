# Spec Delta

## ADDED Requirements

### Requirement: Finds the Server app's server
On the desktop app's welcome screen, when a Lithium server other than the app's own answers on this computer's default port, the screen SHALL offer it first as "Lithium Server on this computer". Choosing it SHALL connect to it like any found server. The app's own built-in server SHALL keep working as before.

#### Scenario: Server app running local-only
- **WHEN** the Lithium Server app runs with sharing off, and someone opens the desktop app's welcome screen
- **THEN** "Lithium Server on this computer" is the first choice, and picking it connects to that server

#### Scenario: No Server app
- **WHEN** no server answers on this computer's default port
- **THEN** the welcome screen is unchanged
