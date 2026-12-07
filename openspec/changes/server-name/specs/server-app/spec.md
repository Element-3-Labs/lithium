## MODIFIED Requirements

### Requirement: Runs the server
The app SHALL start the bundled server when it launches, unless "Start the server when the app opens" is off or the app has not been set up yet (see "First-launch setup"). It SHALL show whether the server is starting, running, stopped or crashed. It SHALL offer Start, Stop and Restart, and Open Lithium, which opens the web UI in the default browser. While the server runs it SHALL show its version and the addresses other devices can use. When the server has no owner yet, the main action SHALL read "Set up your server" and open the setup wizard in the browser.

#### Scenario: First launch
- **WHEN** someone opens the app for the first time
- **THEN** no server starts, and the app's window opens on the first-launch setup

#### Scenario: After setup
- **WHEN** the person finishes the first-launch setup
- **THEN** the server starts with the chosen name and data folder, the app shows Running, and its main action opens the setup wizard

#### Scenario: Stop
- **WHEN** the person clicks Stop
- **THEN** the server shuts down gracefully, finishing its in-flight requests, and the app shows Stopped

## ADDED Requirements

### Requirement: First-launch setup
Until it has been set up, the app SHALL NOT start the server or add a login item, and its window SHALL open on a setup screen, even when launched at login or hidden. The screen SHALL ask for:
- **Name:** filled in with this computer's name, as the server would choose it.
- **Data folder:** filled in with the default folder, with "Choose another folder".
- **Port:** filled in with 8730. When that port is taken, the next free one is filled in instead, and the screen says why.

When the chosen folder already holds a Lithium server, the screen SHALL say so, fill in that server's name, and say that its library will be used as it is. "Start the server" SHALL save the settings, apply the name and start the server. Leaving the screen, or quitting, SHALL save nothing, so the next launch asks again. The name SHALL follow the server's rule (1 to 100 characters after trimming); the folder SHALL be one the app can write to; the port SHALL be 1 to 65535 and free on this computer.

#### Scenario: Defaults accepted
- **WHEN** the person opens the app for the first time and clicks "Start the server" without changing anything
- **THEN** the server starts in the default data folder, named after this computer
- **AND** the next launches start it without asking

#### Scenario: Existing server folder
- **WHEN** the person chooses a folder that holds a Lithium server named "Attic"
- **THEN** Name shows "Attic" and the screen says that server's library will be used

#### Scenario: Port taken
- **WHEN** the person enters a port another program listens on and clicks "Start the server"
- **THEN** nothing is saved and the screen says the port is in use, suggesting a free one

#### Scenario: Quit during setup
- **WHEN** the person quits the app on the setup screen
- **THEN** no settings file and no login item exist, and the next launch shows the setup screen again

### Requirement: Name the server
The app's Settings SHALL show the server's name first, in a field that saves on Enter or when it loses focus, whether the server runs or not. It SHALL refuse a name that is empty or longer than 100 characters, keep the saved name and say why. When the server runs, a saved rename SHALL offer to restart it, because the network announcement keeps the old name until then.

#### Scenario: Rename while stopped
- **WHEN** the server is stopped and the person types "Living room" in Name and presses Enter
- **THEN** the server starts with the name "Living room"

#### Scenario: Rename while running
- **WHEN** the server runs and the person saves a new name
- **THEN** devices that read the server's name see the new one
- **AND** the app offers "Restart now" so devices on the network find it under the new name
