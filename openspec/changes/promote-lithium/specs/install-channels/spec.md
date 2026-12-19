# Spec Delta

## Purpose

Lets people install Lithium from the app stores and package managers they already use (NAS app stores, Homebrew, winget, Flathub), from files kept in the repository and updated with each release.

## ADDED Requirements

### Requirement: Install files in the repository
The repository SHALL hold, under `packaging/`, the files each channel needs to install Lithium: an Unraid template, a CasaOS app, an Umbrel app and a TrueNAS app (each running the server image `ghcr.io/element-3-labs/lithium`), a Homebrew cask (the desktop app for macOS), a winget manifest (the Windows installer) and a Flathub manifest (the Linux desktop app). Each SHALL use working defaults only: the server's port, a data folder and a media folder, and nothing to fill in before it starts. Each SHALL name the project's license, website and repository.

#### Scenario: A NAS app store
- **WHEN** someone installs Lithium from the Unraid template with its defaults
- **THEN** the server starts on its port with its data in the app data folder, and its first-run page opens

#### Scenario: The files are valid
- **WHEN** the repository's checks run
- **THEN** each install file is checked against its format (YAML or XML parses, required fields are present, a versioned file's addresses and checksums match its release's files)

### Requirement: Updated with each release
The container apps (Unraid, CasaOS, Umbrel, TrueNAS) SHALL use the image's `latest` tag, so they need no change per release. The files that name a version (the Homebrew cask, the winget manifest, the Flathub manifest) SHALL be written by the release workflow for that version, with its download addresses and checksums, and attached to the GitHub release; the workflow SHALL NOT commit to the repository.

#### Scenario: A new version
- **WHEN** v1.0.0 is published
- **THEN** its release holds the Homebrew cask, the winget manifest and the Flathub manifest for 1.0.0, with the checksums of the files they install

#### Scenario: A container app
- **WHEN** a new version is published
- **THEN** the Unraid template is unchanged and installs the new version through the `latest` tag

### Requirement: Outside stores only with the owner's OK
Sending a channel's file to its outside store or index (Unraid Community Apps, CasaOS and Umbrel app stores, TrueNAS apps, a Homebrew tap, winget-pkgs, Flathub) SHALL be a pull request or submission made only after the owner agrees to that one channel.

#### Scenario: Without an OK
- **WHEN** an install file is added or updated
- **THEN** no pull request is opened outside this repository until the owner agrees to it
