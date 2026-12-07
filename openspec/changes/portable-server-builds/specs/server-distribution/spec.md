## ADDED Requirements

### Requirement: Server archives for every common platform
Each release SHALL publish a server archive for Linux x64, Linux arm64, Linux 32-bit Arm (armv7), macOS on Apple silicon and Intel, Windows x64 and Windows on Arm. Each archive SHALL hold the server, Lithium's FFmpeg and ffprobe, the web app and the licenses, and SHALL run once unpacked, with nothing else to install.

#### Scenario: An older Linux
- **WHEN** someone unpacks the Linux x64 archive on Debian 10 or Rocky Linux 8 and starts `lithium-server`
- **THEN** the server and its FFmpeg run

#### Scenario: A fresh Windows
- **WHEN** someone unzips the Windows archive on a Windows without the Visual C++ Redistributable
- **THEN** `lithium-server.exe` and its FFmpeg run

#### Scenario: A browser download on a Mac
- **WHEN** someone downloads the macOS archive with a browser and starts `lithium-server`
- **THEN** macOS opens it without refusing it as from an unidentified developer

### Requirement: Linux programs need only glibc
The Linux server and FFmpeg SHALL need no library from the system but glibc's own, with glibc 2.28 or later (2.31 for armv7). The release build SHALL fail when a Linux program needs anything more.

#### Scenario: A library slips in
- **WHEN** a Linux build links a system library other than glibc's
- **THEN** the build stops with an error naming it

### Requirement: Docker image
Each release SHALL publish the server as a Docker image for `linux/amd64`, `linux/arm64` and `linux/arm/v7`, tagged with its version. Publishing the release SHALL tag that image `latest`. The image SHALL keep its data in `/data`, listen on port 8730, and run as a user other than root. Every server setting SHALL work as a `LITHIUM_*` environment variable.

#### Scenario: Running the image
- **WHEN** someone runs `docker run -p 8730:8730 -v lithium-data:/data ghcr.io/element-3-labs/lithium:latest`
- **THEN** the web app answers on port 8730 and its data survives a new container

### Requirement: FFmpeg builds stay where servers pinned them
A new build of Lithium's FFmpeg SHALL be published as a new release, never replacing the files of one that servers already out pin.

#### Scenario: A server from an earlier release
- **WHEN** a server released before a new FFmpeg build has no FFmpeg and downloads it
- **THEN** it finds the files it pinned, unchanged
