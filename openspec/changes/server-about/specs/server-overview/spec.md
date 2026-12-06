## ADDED Requirements

### Requirement: About this server
`GET /api/v1/stats/server` SHALL return, for administrators only (403 otherwise):
- the version, operating system and architecture, the address and port it listens on, the config file read (or none), the data folder, where the data folder was chosen (`default`, `flag`, `env`, `file` or `desktop`), whether LAN discovery is on, and the log level;
- the free and total space of the data folder's disk, and the data folder's parts by size, biggest first, with database files counted together;
- the FFmpeg and ffprobe programs, FFmpeg's version, whether ffprobe works, the hardware acceleration mode, the encoders in use and the conversion limit;
- the address apps on the network reach the server at (none when it listens on this machine only), the server ID, and whether remote access is on.

The Overview page SHALL end with an "About this server" section showing them as text, with Copy buttons for the data folder, addresses and server ID, and a hint on how to move the data folder that matches where it was chosen.

#### Scenario: Admin reads where the data is
- **WHEN** an administrator opens the Overview
- **THEN** "About this server" shows the data folder path, its size by part and the free space on its disk
- **AND** a hint says how to change it: the `--data-dir` flag, the `LITHIUM_DATA_DIR` variable, `data_dir` in the config file, or that the desktop app keeps it

#### Scenario: Not an admin
- **WHEN** a person who is not an administrator asks for `/api/v1/stats/server`
- **THEN** the server answers 403

#### Scenario: Server on this computer only
- **WHEN** the server listens on 127.0.0.1
- **THEN** no network address is shown, and the section says other devices can't reach it

### Requirement: Most listened
`GET /api/v1/stats/activity` SHALL return `top_albums`: the ten albums listened to most over the period, ranked by listening time, each track counting under its album, with the album's artist. `top_titles` SHALL count movies and shows only. The Overview SHALL show them in a "Most listened" panel beside "Most watched".

#### Scenario: Music is played
- **WHEN** a person listens to tracks of an album
- **THEN** "Most listened" lists the album with its artist and the time listened
- **AND** "Most watched" doesn't list the tracks

## MODIFIED Requirements

### Requirement: Overview page
The web UI SHALL open a server's administration on an Overview page in four tabs, the chosen one kept in the address (`?tab=`), Status by default:
- **Status**: the machine's health, the collection and server figures, Needs attention, Now playing and Recently added;
- **Activity**: plays over time, Most watched, Most listened and Top viewers;
- **Collection**: libraries and disks, quality (resolution, video, audio, files) and insights (genres, decades, actors, directors);
- **System**: About this server.

Every panel SHALL be readable without charts (values written as text). The tabs and every panel SHALL be usable with a D-pad: arrows move between tabs.

#### Scenario: Open a server
- **WHEN** an administrator selects a server in the sidebar
- **THEN** the Overview opens on Status, with its health and totals

#### Scenario: Something to fix
- **WHEN** a film is unmatched
- **THEN** Needs attention on Status lists it, linked to its page

#### Scenario: A tab is kept
- **WHEN** an administrator opens the Collection tab and reloads the page
- **THEN** the Overview opens on Collection
