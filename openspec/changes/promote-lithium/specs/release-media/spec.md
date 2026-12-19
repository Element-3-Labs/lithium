# Spec Delta

## Purpose

Keeps Lithium's screenshots and demo clip as current as the app, by capturing them for each release on a demo server and handing them to a person to review before any is used.

## ADDED Requirements

### Requirement: Capture a release's screens
For each release, the production workflow SHALL start that release's server with the demo media, capture the website's screenshots (Home, a title page, the player, the music library, the wanted list) and a short clip (at most 20 seconds) of moving through the Movies library, a title and playback, and attach them to the workflow run. Captures SHALL show no splash screen, warning banners or job pills. The step SHALL NOT fail or hold the release.

#### Scenario: A release
- **WHEN** a release is published
- **THEN** the run holds the screenshots and the clip for that version

#### Scenario: The capture fails
- **WHEN** the demo server can't start
- **THEN** the run reports it and the release is published anyway

### Requirement: Reviewed before use
Captures SHALL NOT be committed, published or posted by the workflow: a person reviews them first, because only credited works may appear. Once reviewed, they replace the website's and the README's pictures in one commit.

#### Scenario: Nothing is published by itself
- **WHEN** the capture step finishes
- **THEN** the repository, the website and the announcements are unchanged
