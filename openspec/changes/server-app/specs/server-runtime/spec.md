# Spec Delta

## ADDED Requirements

### Requirement: Manager control
When started with a manager secret (`LITHIUM_MANAGER_SECRET`), the server SHALL expose manager endpoints, and only then. These endpoints SHALL accept only requests that come from the loopback interface and carry that secret as a bearer token, and SHALL answer every other request with 404.
- The activity endpoint SHALL return the number of playback sessions, transcodes and active downloads.
- The shutdown endpoint SHALL start the same graceful shutdown as SIGTERM.

The secret SHALL never be logged. On macOS and Linux, a server started with a manager secret SHALL also shut down gracefully when the app that started it is gone.

#### Scenario: Without the secret
- **WHEN** a request to a manager endpoint has no secret, a wrong one, or comes from another computer
- **THEN** the server answers 404

#### Scenario: Shutdown
- **WHEN** the manager calls the shutdown endpoint with the right secret
- **THEN** in-flight requests finish, and the process exits with status 0

#### Scenario: The app is gone
- **WHEN** the app that started the server exits without stopping it, or crashes
- **THEN** the server shuts down gracefully within a few seconds instead of running on alone

#### Scenario: Not started by a manager
- **WHEN** the server runs without a manager secret
- **THEN** the manager endpoints do not exist

### Requirement: Data folder set by the Server app
When the Lithium Server app launches the server, the server SHALL report the data folder's source as the Server app. The server's About page SHALL then say the folder is set in the Lithium Server app.

#### Scenario: About page
- **WHEN** an owner opens the About tab of a server run by the Server app
- **THEN** the data folder line says it is set in the Lithium Server app
