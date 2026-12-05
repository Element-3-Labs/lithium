## ADDED Requirements

### Requirement: FFmpeg comes with Lithium
The server SHALL use, in order: the FFmpeg and ffprobe programs configured; the ones next to its own executable; the ones it downloaded into its data folder; the ones on the system PATH. People SHALL NOT need to install FFmpeg for the desktop app or a server release.

#### Scenario: The desktop app on a Mac without FFmpeg
- **WHEN** a person installs the desktop app on a Mac where FFmpeg isn't installed, and plays an MKV movie
- **THEN** the bundled server converts it with the FFmpeg bundled next to it

### Requirement: Getting FFmpeg when it's missing
When no working FFmpeg is found, the server SHALL download its platform's LGPL build of `ffmpeg` and `ffprobe` from Lithium's releases into its data folder, SHALL refuse a file whose SHA-256 isn't the one pinned in the server, and SHALL start without it when the download fails, logging why.

#### Scenario: A tampered download
- **WHEN** the downloaded file's SHA-256 differs from the pinned one
- **THEN** the server deletes it, doesn't run it, and logs that FFmpeg could not be obtained

### Requirement: Only an LGPL FFmpeg is shipped
Every FFmpeg Lithium ships or downloads SHALL be built without GPL or non-free components, and SHALL come with the LGPL-2.1 license, its version, configure flags and the address of its source.

#### Scenario: Checking a build
- **WHEN** the bundled `ffmpeg -version` is run
- **THEN** its configuration shows no `--enable-gpl` and no `--enable-nonfree`
