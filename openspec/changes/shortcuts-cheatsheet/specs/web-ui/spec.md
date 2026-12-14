## ADDED Requirements

### Requirement: Keyboard shortcuts cheatsheet
On a device with a keyboard or a remote (TV mode, or a device that isn't touch-only), the profile menu SHALL offer Keyboard shortcuts, which opens a dialog listing by group the shortcuts active on that device, each with its keys and what it does. Shortcuts the device doesn't have SHALL NOT be listed (the Find palette and the voice key on a TV, history keys outside the desktop app), and keys SHALL be named as the device names them (⌘ on a Mac, Ctrl elsewhere, OK and Back on a TV). The dialog SHALL be usable with a keyboard or a remote alone.

#### Scenario: A computer's browser
- **WHEN** the person opens the profile menu in a desktop browser and chooses Keyboard shortcuts
- **THEN** the dialog lists Find with ⌘P or Ctrl+P, the player's keys and holding Up for the full player, and Escape closes it, focus back on the profile button

#### Scenario: TV mode
- **WHEN** the person opens Keyboard shortcuts in TV mode
- **THEN** keys are named OK and Back, and there is no Find palette

#### Scenario: A touch-only phone
- **WHEN** the person opens the profile menu on a touch-only device
- **THEN** there is no Keyboard shortcuts entry
