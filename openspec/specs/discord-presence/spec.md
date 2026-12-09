# discord-presence Specification

## Purpose
TBD - created by archiving change discord-presence. Update Purpose after archive.

## Requirements

### Requirement: Discord status from the desktop app
When the person turns on "Show what I listen to on Discord", the desktop app SHALL set their Discord status to "Listening to" the music playing here: the title, "by" its artist, the album, the elapsed and total time, and a button to Lithium's website. It SHALL update on a song change, a pause or resume, and a seek, not every second. Videos SHALL never be shown. Pausing, stopping, turning the setting off or quitting SHALL clear the status. The setting SHALL be off by default and kept on the device.

#### Scenario: A song plays
- **WHEN** the setting is on and a song plays
- **THEN** Discord shows "Listening to" its title, by its artist, with its elapsed and total time

#### Scenario: Paused
- **WHEN** the song is paused
- **THEN** the Discord status is cleared

#### Scenario: A video
- **WHEN** a movie plays with the setting on
- **THEN** nothing is sent to Discord

#### Scenario: Off by default
- **WHEN** a person who never turned it on plays a song
- **THEN** nothing is sent to Discord

#### Scenario: Discord isn't running
- **WHEN** a song plays and Discord isn't open
- **THEN** the app goes on quietly and tries again on the next update

### Requirement: Only where it can work
The setting SHALL show only in the desktop app, and only when the app was built with a Discord application id. Artwork SHALL be sent to Discord only from a public https address; otherwise the status shows Lithium's own image, so no local or signed-in address reaches Discord.

#### Scenario: In a browser
- **WHEN** a person opens Settings → Playback in a browser
- **THEN** there is no Discord setting

#### Scenario: Built without an id
- **WHEN** the desktop app was built without `LITHIUM_DISCORD_APP_ID`
- **THEN** there is no Discord setting

#### Scenario: Artwork on the local server
- **WHEN** the song's artwork is served by the person's server
- **THEN** Discord shows Lithium's image, and the server's address is not sent
