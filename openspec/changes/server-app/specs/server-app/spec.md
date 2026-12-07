# server-app Specification

## Purpose
A standalone app for macOS, Windows and Linux that runs a Lithium server for the household. It starts the server, configures it, keeps it running and keeps it up to date, without a terminal.

## ADDED Requirements

### Requirement: Runs the server
The app SHALL start the bundled server when it launches, unless "Start the server when the app opens" is off. It SHALL show whether the server is starting, running, stopped or crashed. It SHALL offer Start, Stop and Restart, and Open Lithium, which opens the web UI in the default browser. While the server runs it SHALL show its version and the addresses other devices can use. When the server has no owner yet, the main action SHALL read "Set up your server" and open the setup wizard in the browser.

#### Scenario: First launch
- **WHEN** someone opens the app for the first time
- **THEN** the server starts with the default settings, the app shows Running, and its main action opens the setup wizard

#### Scenario: Stop
- **WHEN** the person clicks Stop
- **THEN** the server shuts down gracefully, finishing its in-flight requests, and the app shows Stopped

### Requirement: Lives in the tray
The app SHALL keep an icon in the menu bar (macOS) or the system tray (Windows, Linux). Its menu SHALL show the server state and hold Open Lithium, Start or Stop, Restart, Settings and Quit. Closing the window SHALL leave the app and the server running. Quit SHALL stop the server gracefully, then exit. Opening the app a second time SHALL bring the running instance's window forward instead of starting another one.

#### Scenario: Close the window
- **WHEN** the person closes the window
- **THEN** the server keeps running and the tray icon stays

#### Scenario: Second launch
- **WHEN** the app is opened while it already runs
- **THEN** the existing window comes forward, and no second server starts

### Requirement: Settings with working defaults
The app SHALL offer these settings, each with a working default:
- data folder (default: the standalone server's default data folder);
- share with devices on the network (on);
- start at login (on);
- start the server when the app opens (on);
- install updates automatically (on).

Below them, without an "Advanced" toggle, it SHALL offer port (8730), hardware acceleration and maximum simultaneous transcodes. Changes that need a restart SHALL say so and offer it. Changing the data folder SHALL NOT move or delete any data, and the setting SHALL say so. When "share" is off, the server SHALL listen on this computer only and SHALL NOT announce itself on the network.

#### Scenario: Port in use
- **WHEN** the server can't start because its port is taken
- **THEN** the app says which port is in use and suggests a free one

#### Scenario: Not shared
- **WHEN** "Share with devices on your network" is off and the server restarts
- **THEN** it accepts connections from this computer only and is not discoverable on the LAN

### Requirement: Start at login
With "Start at login" on, the app SHALL start when the person logs in, hidden in the tray, and SHALL start the server. Turning it off SHALL remove the login item.

#### Scenario: Log in
- **WHEN** the person logs in with "Start at login" on
- **THEN** the app starts in the tray without opening its window, and the server runs

### Requirement: Restarts after a crash
When the server exits without being asked to, the app SHALL restart it, waiting longer each time (about 2 s, 10 s, then 60 s). After three failed restarts in a row it SHALL stay stopped and show "Crashed" with a link to the log. A server that runs for 10 minutes SHALL reset the count.

#### Scenario: One crash
- **WHEN** the server process dies unexpectedly
- **THEN** the app restarts it and it runs again

#### Scenario: Keeps crashing
- **WHEN** the server fails three restarts in a row
- **THEN** the app stops trying and shows Crashed, with the end of the log

### Requirement: Server log
The app SHALL show the server's recent log (at least the last 500 lines), updating live, with a level filter, a Copy action and an Open logs folder action. It SHALL keep the previous run's log next to the current one.

#### Scenario: Read the log
- **WHEN** the person opens Logs while the server runs
- **THEN** new lines appear within a few seconds, and the filter hides lines below the chosen level

### Requirement: Automatic updates when idle
The app SHALL check the Server app's update feed at launch and every 6 hours. It SHALL only install updates signed with the project's key. With "Install updates automatically" on, it SHALL download an update in the background and install it only when nothing is playing and nothing is being transcoded. It SHALL then stop the server gracefully, install, relaunch, and start the server again. With the setting off, it SHALL show "Lithium X is ready" with an Install and restart action, in the window and the tray menu.

#### Scenario: Someone is watching
- **WHEN** an update is downloaded while a stream plays
- **THEN** the app waits, and installs after the stream ends

#### Scenario: Ask mode
- **WHEN** automatic updates are off and an update is found
- **THEN** nothing is installed until the person clicks Install and restart

### Requirement: Narrow permissions
The app's web view SHALL only reach the app's own commands. It SHALL have no general shell or filesystem access; the folder chooser is the system dialog.

#### Scenario: No shell
- **WHEN** code in the app's web view tries to run a program
- **THEN** there is no API for it
