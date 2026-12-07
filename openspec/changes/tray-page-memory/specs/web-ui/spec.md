## ADDED Requirements

### Requirement: The app reopens on its last page
An app (desktop, TV, Android) SHALL reopen on the page it was last on, unless the person turned that off. It SHALL NOT reopen on Home's own address, sign-in and setup pages, Who's watching?, or the desktop's tray player and voice windows, whose pages share the app's storage.

#### Scenario: The tray player was open last
- **WHEN** the desktop app starts after its tray player was shown
- **THEN** the main window opens on the last page of the main window, not the tray player's page
