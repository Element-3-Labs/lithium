# system-notifications Specification

## Purpose
TBD - created by archiving change system-notifications. Update Purpose after archive.

## Requirements

### Requirement: System notifications, set per device
The app SHALL show system notifications only after the user turns them on for this device (granting the system's permission), only for the groups left on (Playback, Downloads, Library, Requests and casting), and by default only while the app isn't in front; an "Always" choice SHALL show them in front too.

#### Scenario: A new song while the app is in the background
- **WHEN** notifications are on and the next song starts while Lithium isn't in front
- **THEN** a notification shows the song's title, with its artist and album

#### Scenario: In front
- **WHEN** the same happens while Lithium is in front and "Always" isn't chosen
- **THEN** no notification shows

#### Scenario: A group turned off
- **WHEN** the Playback switch is off
- **THEN** new songs show no notification, and other groups still do

#### Scenario: Permission refused
- **WHEN** the system refuses the permission as notifications are turned on
- **THEN** they stay off and the app says how to allow them
