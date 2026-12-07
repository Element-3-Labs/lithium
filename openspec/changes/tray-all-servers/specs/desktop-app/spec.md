## ADDED Requirements

### Requirement: The mini player searches every signed-in server
The tray's mini player SHALL search every server the app is signed in to, list the results in turns from each, and add or play each result from its own server. It SHALL say the server didn't answer only when no server answered.

#### Scenario: Two servers
- **WHEN** the app is signed in to two servers and the person types "muse" in the mini player
- **THEN** music from both servers is listed, and adding one plays it from the server it came from

#### Scenario: An entry without a sign-in comes first
- **WHEN** the device keeps a server entry without a sign-in before the signed-in one
- **THEN** the mini player's search and other apps still come from the signed-in server
