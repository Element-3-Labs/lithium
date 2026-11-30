# Spec Delta

## MODIFIED Requirements

### Requirement: Served by the server
The web UI SHALL be a static single-page build. `lithium-server` SHALL serve it from its web UI directory, and there it SHALL talk only to that server's `/api/v1` API and event stream.

The same build SHALL also run inside the platform apps (desktop, Android TV, Tizen, webOS, Xbox). There:
- it SHALL first ask for a server's address and check that a Lithium server answers there;
- it SHALL remember the address;
- it SHALL then talk only to that server.

#### Scenario: Open the server in a browser
- **WHEN** a user opens `http://<server>:8730/` with the web UI build configured
- **THEN** the web UI loads without any other web server

#### Scenario: First start in an app
- **WHEN** someone opens the Android TV app for the first time
- **THEN** it asks for the server's address, checks it, and then shows sign-in for that server

#### Scenario: Wrong address in an app
- **WHEN** the address doesn't answer as a Lithium server
- **THEN** the app says so and doesn't save it
