## ADDED Requirements

### Requirement: Opened from elsewhere, the window comes forward
When the desktop app opens a page on a command from another app, Raycast or an agent, it SHALL restore, show and focus its main window, switching to the macOS Space or Windows desktop it is on. Other remote commands SHALL NOT take the focus.

#### Scenario: Open in Lithium from Raycast
- **WHEN** the desktop app's window is on another Space and the person picks "Open in Lithium" on a title in Raycast
- **THEN** macOS switches to that Space and the window shows the title's page, focused

#### Scenario: A remote pause
- **WHEN** another app pauses what the desktop app plays
- **THEN** the desktop app's window does not come forward
