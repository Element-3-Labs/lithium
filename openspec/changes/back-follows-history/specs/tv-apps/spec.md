## ADDED Requirements

### Requirement: A held Back quits a TV app
On Android TV, Samsung (Tizen), LG (webOS) and Xbox, a short press of the remote's Back (the controller's B) SHALL go back in the UI (`window.lithiumBack`) and SHALL never leave the app, Home included. Holding it for 0.8 s SHALL quit the app at once, from any page. On Apple TV, a press of Back SHALL go to the page visited before (else Home; on Home, to its top), and holding it SHALL leave the app (tvOS's own). On an Android phone, Back on Home SHALL put the app in the background.

#### Scenario: Back on Home
- **WHEN** the person presses the remote's Back on Home
- **THEN** the app stays open, on Home

#### Scenario: Back held
- **WHEN** the person holds the remote's Back for a second on any page
- **THEN** the app quits
